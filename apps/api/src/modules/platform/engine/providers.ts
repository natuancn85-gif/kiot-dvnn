/**
 * Nhà cung cấp dịch vụ cho posting-engine (hợp đồng mục 4.4) — bản thật của platform.
 * - Khóa sổ: dùng bản đọc branches.lock_date của posting-engine (dbPeriodLock).
 * - Mã chứng từ: SEQUENCE + 3 quy tắc (thiết lập code_rule): tuần tự / theo thời gian / ngẫu nhiên.
 * - Quyền hủy theo tuổi chứng từ (QĐ-11, 01 A1).
 * - Nhật ký: audit_logs cùng giao dịch (dbAudit).
 */
import { randomInt } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { CODE_SEQUENCES, DOC_TYPES, DomainError, formatCode } from '@kiot/contracts'
import { businessDate } from '@kiot/domain-core'
import {
  type AuditSink,
  type CancelInfo,
  type CancelPolicyProvider,
  type CodeProvider,
  type PeriodLockProvider,
  type SavedDocRef,
  type ShiftProvider,
  type ShiftQuery,
  type Tx,
  dbAudit,
  dbPeriodLock,
  noShift,
} from '@kiot/posting-engine'
import { NotificationService } from '../notifications/notification.service'
import { PermissionService } from '../permissions/permission.service'

export type CodeRule = 'SEQUENTIAL' | 'TIME' | 'RANDOM'
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ' // 32 ký tự, bỏ 0/O/1/I dễ nhầm

function base32(n: bigint): string {
  let s = ''
  let x = n
  do {
    s = ALPHABET.charAt(Number.parseInt((x % 32n).toString(), 10)) + s
    x /= 32n
  } while (x > 0n)
  return s
}

/**
 * Định dạng mã từ số thứ tự n (duy nhất toàn hệ thống nhờ SEQUENCE):
 * - SEQUENTIAL: HD000123
 * - TIME: HD + yyMMdd (ngày kinh doanh) + 6 số → HD261129000123
 * - RANDOM: HD + 6 ký tự ngẫu nhiên + base32(n) — phần đuôi duy nhất nên mã không bao giờ trùng.
 */
export function formatDocCode(docType: string, n: bigint, rule: CodeRule, now: Date): string {
  if (rule === 'TIME')
    return docType + businessDate(now).slice(2).replaceAll('-', '') + String(n).padStart(6, '0')
  if (rule === 'RANDOM') {
    let r = ''
    for (let i = 0; i < 6; i++) r += ALPHABET[randomInt(32)]
    return docType + r + base32(n)
  }
  return formatCode(docType, n)
}

/** Mã máy bán M001… (QĐ-08; CHECK ^M[0-9]{3,5}$). */
export const formatDeviceCode = (n: bigint): string => 'M' + String(n).padStart(3, '0')

const DOCUMENT_TYPES = new Set<string>(DOC_TYPES)

@Injectable()
export class PlatformCodes implements CodeProvider {
  async next(tx: Tx, docType: string): Promise<string> {
    const seq = CODE_SEQUENCES[docType as keyof typeof CODE_SEQUENCES]
    if (!seq) throw new Error(`Chưa có sequence cho loại mã ${docType}`)
    const r = await tx.query<{ n: string }>(`SELECT nextval($1::regclass)::text AS n`, [seq])
    const n = BigInt(r.rows[0]!.n)
    if (docType === 'M') return formatDeviceCode(n)
    const table = MASTER_TABLES[docType]
    if (table) return this.nextFree(tx, docType, seq, table, n) // SP, KH, NCC, CB: luôn tuần tự
    if (!DOCUMENT_TYPES.has(docType)) return formatCode(docType, n)
    const s = await tx.query<{ value: CodeRule }>(
      `SELECT value FROM settings WHERE scope = 'SYSTEM' AND key = 'code_rule'`,
    )
    return formatDocCode(docType, n, s.rows[0]?.value ?? 'SEQUENTIAL', new Date())
  }

  /**
   * Mã danh mục (hàng / khách / NCC) có thể đã được gõ tay, nhập Excel hoặc chuyển từ KiotViet (KH014599…) mà bộ đếm
   * chưa biết → số vừa cấp trùng mã đã có thì nhảy bộ đếm qua mã số lớn nhất cùng dạng rồi cấp tiếp (không bao giờ lùi).
   */
  private async nextFree(tx: Tx, prefix: string, seq: string, table: string, n: bigint): Promise<string> {
    const code = formatCode(prefix, n)
    const used = await tx.query(`SELECT 1 FROM ${table} WHERE code = $1`, [code])
    if (!used.rowCount) return code
    const r = await tx.query<{ n: string }>(
      `SELECT nextval($1::regclass)::text AS n
         FROM (SELECT setval($1::regclass, GREATEST(
                 (SELECT last_value FROM ${seq}),
                 COALESCE((SELECT max(substring(code FROM $2)::bigint) FROM ${table} WHERE code ~ $2), 0)
               ))) s`,
      [seq, `^${prefix}([0-9]{1,15})$`],
    )
    return formatCode(prefix, r.rows[0]!.n)
  }

  /**
   * CR-044: đẩy bộ đếm mã danh mục (SP, CB, KH, NCC) lên mã số lớn nhất đang có — chạy sau khi chuyển dữ liệu /
   * nhập Excel nhiều mã gõ tay, để mã tự sinh lần sau không phải dò trùng. Không bao giờ lùi bộ đếm.
   */
  async syncMasterCounters(tx: Tx): Promise<{ prefix: string; next: string }[]> {
    const out: { prefix: string; next: string }[] = []
    for (const [prefix, table] of Object.entries(MASTER_TABLES)) {
      const seq = CODE_SEQUENCES[prefix as keyof typeof CODE_SEQUENCES]
      const r = await tx.query<{ n: string }>(
        `WITH m AS (SELECT COALESCE(max(substring(code FROM $2)::bigint), 0) AS mx FROM ${table} WHERE code ~ $2),
              s AS (SELECT last_value, is_called FROM ${seq})
         SELECT (CASE WHEN m.mx > 0 AND m.mx >= s.last_value THEN setval($1::regclass, m.mx) + 1
                      WHEN s.is_called THEN s.last_value + 1
                      ELSE s.last_value END)::text AS n
           FROM m, s`,
        [seq, `^${prefix}([0-9]{1,15})$`],
      )
      out.push({ prefix, next: formatCode(prefix, BigInt(r.rows[0]!.n)) })
    }
    return out
  }
}

/** Bảng chứa mã danh mục theo tiền tố (mã danh mục luôn tuần tự, không theo code_rule). */
const MASTER_TABLES: Record<string, string> = {
  SP: 'products',
  CB: 'products',
  KH: 'customers',
  NCC: 'suppliers',
}

/** Số ngày quản lý chi nhánh được hủy (01 A1: chứng từ trong 7 ngày gần nhất). */
export const MANAGER_CANCEL_DAYS = 7

export const daysBetween = (fromDate: string, toDate: string): number =>
  (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000

/**
 * Luật "chứng từ của mình" cho người chỉ có quyền `platform.doc_cancel.own_shift` (CR-054):
 * mặc định = cùng ngày kinh doanh. S16 (kết ca) thay bằng "trong ca đang mở" qua setOwnDocRule.
 */
export type OwnDocRule = (tx: Tx, actorId: string, doc: SavedDocRef, at: Date) => Promise<boolean>
export const sameBusinessDayRule: OwnDocRule = async (_tx, _a, doc, at) =>
  businessDate(doc.txnTime) === businessDate(at)

@Injectable()
export class PlatformCancelPolicy implements CancelPolicyProvider {
  private ownDocRule: OwnDocRule = sameBusinessDayRule

  constructor(
    private readonly perms: PermissionService,
    private readonly notify: NotificationService,
  ) {}

  setOwnDocRule(rule: OwnDocRule): void {
    this.ownDocRule = rule
  }

  async check(tx: Tx, actorId: string, doc: SavedDocRef, at: Date, info?: CancelInfo): Promise<void> {
    const u = await tx.query<{ is_owner: boolean }>(`SELECT is_owner FROM users WHERE id = $1`, [actorId])
    if (!u.rows[0]) throw new DomainError('PERMISSION_DENIED', 'Người thao tác không tồn tại')
    if (u.rows[0].is_owner) return
    await this.allowed(tx, actorId, doc, at)
    // CR-054: người khác Chủ cửa hàng hủy / sửa → báo ngay Chủ cửa hàng + chính người hủy (cùng giao dịch: hủy lỗi thì
    // không báo). Thông báo này không bị "Đánh dấu đã đọc tất cả" xóa — phải bấm "Đã xem" ở dải cảnh báo đầu trang.
    const owners = await tx.query<{ id: string }>(
      `SELECT id FROM users WHERE is_owner AND deleted_at IS NULL AND status = 'ACTIVE'`,
    )
    const who = await tx.query<{ display_name: string }>(`SELECT display_name FROM users WHERE id = $1`, [
      actorId,
    ])
    await this.notify.send(
      tx,
      {
        template: DOC_CANCELLED_TEMPLATE,
        branchId: doc.branchId,
        // Người lập chứng từ cũng thấy (chứng từ của mình bị người khác hủy / sửa).
        userIds: [...owners.rows.map((x) => x.id), actorId, ...(doc.createdBy ? [doc.createdBy] : [])],
        data: {
          docType: doc.docType,
          docId: doc.docId,
          code: doc.code,
          action: info?.action ?? 'CANCEL',
          reason: info?.reason ?? null,
          actorId,
          actorName: who.rows[0]?.display_name ?? '',
        },
      },
      // Cùng mã sự kiện: Chủ cửa hàng bấm "Đã xem" → hết cho cả người hủy / người lập.
      `cancel:${doc.docId}:${info?.action ?? 'CANCEL'}`,
    )
  }

  private async allowed(tx: Tx, actorId: string, doc: SavedDocRef, at: Date): Promise<void> {
    const acc = await this.perms.branchAccess(tx, actorId, doc.branchId, false)
    if (!acc.member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh của chứng từ này')
    if (acc.permissions.has('platform.doc_cancel.any_age')) return
    const age = daysBetween(businessDate(doc.txnTime), businessDate(at))
    if (acc.permissions.has('platform.doc_cancel.within_7_days')) {
      if (age <= MANAGER_CANCEL_DAYS) return
      throw new DomainError(
        'CANCEL_NOT_ALLOWED_AGE',
        `Chỉ được hủy/sửa chứng từ trong ${MANAGER_CANCEL_DAYS} ngày gần nhất`,
        { docCode: doc.code, ageDays: age },
      )
    }
    if (!acc.permissions.has('platform.doc_cancel.own_shift'))
      // CR-054 (chủ dự án 05/12/2026): hủy / sửa chứng từ đã hoàn thành mặc định chỉ Chủ cửa hàng — tránh thu tiền rồi hủy.
      throw new DomainError(
        'PERMISSION_DENIED',
        'Chỉ Chủ cửa hàng (hoặc người được cấp quyền hủy chứng từ) được hủy / sửa chứng từ đã hoàn thành',
        { docCode: doc.code },
      )
    if (doc.createdBy !== actorId)
      // Không phải chuyện tuổi chứng từ → mã quyền (thử 10 tài khoản 03/12: trước đây trả CANCEL_NOT_ALLOWED_AGE)
      throw new DomainError('PERMISSION_DENIED', 'Chỉ được hủy/sửa chứng từ do chính mình lập', {
        docCode: doc.code,
      })
    if (await this.ownDocRule(tx, actorId, doc, at)) return
    throw new DomainError(
      'CANCEL_NOT_ALLOWED_AGE',
      'Chỉ được hủy/sửa chứng từ của mình trong ca/ngày đang làm',
      {
        docCode: doc.code,
        ageDays: age,
      },
    )
  }
}

/** CR-054: thông báo hủy / sửa chứng từ (dải cảnh báo đầu trang). */
export const DOC_CANCELLED_TEMPLATE = 'doc.cancelled'

export const platformPeriodLock: PeriodLockProvider = dbPeriodLock
export const platformAuditSink: AuditSink = dbAudit

/**
 * Ca làm việc cho bộ ghi sổ (S16, CR-012). Platform không biết bảng ca (thuộc sales) → module sales cài bản thật
 * qua setResolver khi khởi động; chưa cài = không gắn ca.
 */
@Injectable()
export class PlatformShiftProvider implements ShiftProvider {
  private impl: ShiftProvider = noShift

  setResolver(impl: ShiftProvider): void {
    this.impl = impl
  }

  resolve(tx: Tx, q: ShiftQuery): Promise<string | null> {
    return this.impl.resolve(tx, q)
  }
}
