/**
 * Chuyển tiền giữa chi nhánh (CR-041) — như chuyển hàng: chi nhánh gửi lập phiếu (phiếu chi ở quỹ gửi, trạng thái "Đang chuyển"),
 * chi nhánh nhận bấm "Nhận" → phiếu thu vào **tiền mặt** của chi nhánh nhận. Lúc đang chuyển, tiền không nằm ở quỹ nào.
 *
 * Ghi sổ đi qua CashDocsService (PT / PC của bộ ghi sổ), bảng `fund_branch_transfers` chỉ giữ trạng thái + liên kết.
 * - Gửi: phiếu chi id = Idempotency-Key = id phiếu chuyển; `receive_doc_id` sinh sẵn → nhận nhiều lần vẫn 1 phiếu thu.
 * - Nhận / hủy khóa dòng phiếu chuyển (FOR UPDATE) trong lúc ghi sổ → không thể vừa nhận vừa hủy.
 * - Hủy: chỉ khi "Đang chuyển", ở chi nhánh gửi; phiếu chi được ghi đảo tại ngày hủy (QĐ-11). Đã nhận thì chuyển ngược lại.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError, type PermissionKey } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import type { PostResult } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { type AuthContext, NotificationService, PermissionService, newId } from '../platform'
import { BRANCH_TRANSFER_DOC, CashDocsService } from './cash-docs.service'
import { FundsService } from './funds.service'

export type BranchTransferStatus = 'SENT' | 'RECEIVED' | 'CANCELLED'
export interface BranchTransferDto {
  id: string
  code: string
  status: BranchTransferStatus
  fromBranchId: string
  fromBranchName: string
  toBranchId: string
  toBranchName: string
  fromFundId: string
  fromFundName: string
  toFundId: string | null
  amount: string
  note: string | null
  sendDocId: string
  sendDocCode: string | null
  receiveDocId: string
  receiveDocCode: string | null
  sentBy: string
  sentByName: string | null
  sentAt: string
  receivedBy: string | null
  receivedByName: string | null
  receivedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
}

const SELECT = `SELECT t.*, t.amount::text AS amt, f.name AS from_fund_name, sd.code AS send_code, rd.code AS receive_code,
    us.display_name AS sent_name, ur.display_name AS received_name, bf.name AS from_branch_name, bt.name AS to_branch_name
  FROM fund_branch_transfers t JOIN cash_funds f ON f.id = t.from_fund_id
  JOIN branches bf ON bf.id = t.from_branch_id JOIN branches bt ON bt.id = t.to_branch_id
  LEFT JOIN cash_docs sd ON sd.id = t.send_doc_id LEFT JOIN cash_docs rd ON rd.id = t.receive_doc_id
  LEFT JOIN users us ON us.id = t.sent_by LEFT JOIN users ur ON ur.id = t.received_by`
const iso = (v: unknown) => (v ? (v as Date).toISOString() : null)
const toDto = (x: Record<string, unknown>): BranchTransferDto => ({
  id: x.id as string,
  code: x.code as string,
  status: x.status as BranchTransferStatus,
  fromBranchId: x.from_branch_id as string,
  fromBranchName: x.from_branch_name as string,
  toBranchId: x.to_branch_id as string,
  toBranchName: x.to_branch_name as string,
  fromFundId: x.from_fund_id as string,
  fromFundName: x.from_fund_name as string,
  toFundId: (x.to_fund_id as string) ?? null,
  amount: toD(x.amt as string).toString(),
  note: (x.note as string) ?? null,
  sendDocId: x.send_doc_id as string,
  sendDocCode: (x.send_code as string) ?? null,
  receiveDocId: x.receive_doc_id as string,
  receiveDocCode: (x.receive_code as string) ?? null,
  sentBy: x.sent_by as string,
  sentByName: (x.sent_name as string) ?? null,
  sentAt: iso(x.sent_at)!,
  receivedBy: (x.received_by as string) ?? null,
  receivedByName: (x.received_name as string) ?? null,
  receivedAt: iso(x.received_at),
  cancelledAt: iso(x.cancelled_at),
  cancelReason: (x.cancel_reason as string) ?? null,
})

@Injectable()
export class BranchTransfersService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly docs: CashDocsService,
    private readonly funds: FundsService,
    private readonly perms: PermissionService,
    private readonly notify: NotificationService,
  ) {}

  private need(a: AuthContext, key: PermissionKey) {
    if (!a.permissions.has(key))
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', {
        missing: [key],
      })
  }

  async get(id: string): Promise<BranchTransferDto> {
    const r = await this.pool.query(`${SELECT} WHERE t.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu chuyển tiền')
    return toDto(r.rows[0])
  }

  /** Phiếu chuyển đi / đến các chi nhánh `branchIds` (đã xét quyền ở controller). Mới nhất trước. */
  async list(q: {
    branchIds: string[]
    direction?: 'IN' | 'OUT'
    status?: BranchTransferStatus[]
    q?: string
    limit?: number
  }): Promise<BranchTransferDto[]> {
    const r = await this.pool.query(
      `${SELECT}
       WHERE (($2::text IS NULL OR $2 = 'OUT') AND t.from_branch_id = ANY($1::uuid[])
              OR ($2::text IS NULL OR $2 = 'IN') AND t.to_branch_id = ANY($1::uuid[]))
         AND ($3::text[] IS NULL OR t.status = ANY($3))
         AND ($4::text IS NULL OR t.code ILIKE '%' || $4 || '%' OR t.note ILIKE '%' || $4 || '%'
              OR sd.code ILIKE '%' || $4 || '%' OR rd.code ILIKE '%' || $4 || '%')
       ORDER BY t.sent_at DESC, t.code DESC LIMIT $5`,
      [
        q.branchIds,
        q.direction ?? null,
        q.status?.length ? q.status : null,
        q.q?.trim() || null,
        q.limit ?? 200,
      ],
    )
    return r.rows.map(toDto)
  }

  /** Số phiếu đang chờ chi nhánh nhận (hiện trên nút ở Sổ quỹ). */
  async pendingCount(branchId: string): Promise<number> {
    const r = await this.pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM fund_branch_transfers WHERE to_branch_id = $1 AND status = 'SENT'`,
      [branchId],
    )
    return Number.parseInt(r.rows[0]!.n, 10)
  }

  /** Gửi tiền từ quỹ của chi nhánh đang làm sang tiền mặt chi nhánh khác. id phiếu chuyển = Idempotency-Key. */
  async send(
    a: AuthContext,
    key: string,
    b: { fromFundId: string; toBranchId: string; amount: string; note?: string | null },
  ): Promise<BranchTransferDto> {
    const done = await this.pool.query(`SELECT id FROM fund_branch_transfers WHERE id = $1`, [key])
    if (done.rows[0]) return this.get(key) // gửi lại cùng khóa → trả kết quả cũ
    this.need(a, 'cashbook.payment.create')
    const fromBranchId = a.branchId!
    if (b.toBranchId === fromBranchId)
      throw new DomainError('VALIDATION_FAILED', 'Chọn chi nhánh nhận khác chi nhánh đang làm')
    const to = (
      await this.pool.query<{ id: string; name: string; status: string }>(
        `SELECT id, name, status FROM branches WHERE id = $1`,
        [b.toBranchId],
      )
    ).rows[0]
    if (!to) throw new DomainError('NOT_FOUND', 'Không tìm thấy chi nhánh nhận')
    if (to.status !== 'ACTIVE')
      throw new DomainError('VALIDATION_FAILED', `Chi nhánh ${to.name} đã ngừng hoạt động`)
    const toCash = await this.funds.cashFund(this.pool, b.toBranchId)
    const from = (
      await this.pool.query<{ name: string }>(`SELECT name FROM branches WHERE id = $1`, [fromBranchId])
    ).rows[0]!
    const outType = await this.funds.systemType(
      this.pool,
      'FUND_BRANCH_OUT',
      'Chuyển tiền sang chi nhánh khác',
      'OUT',
    )
    const note = b.note?.trim() || null
    // Mã CTQ + dòng phiếu chuyển ghi cùng 1 giao dịch (khóa tư vấn giữ mã không trùng); phiếu chi ghi trước bằng bộ ghi sổ.
    // Ghi chú phiếu chi không mang mã CTQ → gửi lại cùng khóa sau sự cố vẫn khớp nội dung phiếu chi cũ.
    const code = await withTx(this.pool, async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('cashbook:fund_branch_transfers'))`)
      const n = (
        await tx.query<{ n: string }>(
          `SELECT COALESCE(MAX(substring(code FROM '^CTQ(\\d+)$')::int), 0) + 1 AS n FROM fund_branch_transfers`,
        )
      ).rows[0]!.n
      const c = `CTQ${String(n).padStart(6, '0')}`
      const r = await this.docs.postCash(a, key, {
        docType: 'PC',
        fundId: b.fromFundId,
        voucherTypeId: outType,
        amount: b.amount,
        partnerType: 'OTHER',
        payerPayeeName: `Chi nhánh ${to.name}`,
        businessResult: false,
        note: `Chuyển tiền sang ${to.name}${note ? ` — ${note}` : ''}`,
        relatedDocType: BRANCH_TRANSFER_DOC,
        relatedDocId: key,
      })
      await tx.query(
        `INSERT INTO fund_branch_transfers(id, code, from_branch_id, to_branch_id, from_fund_id, to_fund_id, amount, status, note,
           send_doc_id, receive_doc_id, sent_by, sent_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'SENT',$8,$9,$10,$11,$12)`,
        [
          key,
          c,
          fromBranchId,
          b.toBranchId,
          b.fromFundId,
          toCash,
          b.amount,
          note,
          r.docId,
          newId(),
          a.userId,
          r.txnTime,
        ],
      )
      return c
    })
    await this.notify
      .send(this.pool, {
        template: 'fund_transfer.sent',
        branchId: b.toBranchId,
        permission: 'cashbook.receipt.create',
        data: { transferId: key, code, fromBranchId, fromBranchName: from.name, amount: b.amount },
      })
      .catch(() => 0)
    return this.get(key)
  }

  /** Chi nhánh nhận bấm "Nhận": phiếu thu vào tiền mặt chi nhánh nhận. Nhận lại lần nữa → trả phiếu cũ. */
  async receive(a: AuthContext, id: string): Promise<BranchTransferDto> {
    this.need(a, 'cashbook.receipt.create')
    await withTx(this.pool, async (tx) => {
      const t = (await tx.query(`SELECT * FROM fund_branch_transfers WHERE id = $1 FOR UPDATE`, [id])).rows[0]
      if (!t) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu chuyển tiền')
      if (t.to_branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Đổi sang chi nhánh nhận để nhận tiền')
      if (t.status === 'RECEIVED') return
      if (t.status !== 'SENT') throw new DomainError('VALIDATION_FAILED', `Phiếu ${t.code} đã hủy`)
      const fromName = (
        await tx.query<{ name: string }>(`SELECT name FROM branches WHERE id = $1`, [t.from_branch_id])
      ).rows[0]!.name
      const inType = await this.funds.systemType(
        this.pool,
        'FUND_BRANCH_IN',
        'Nhận tiền từ chi nhánh khác',
        'IN',
      )
      const toCash = await this.funds.cashFund(this.pool, a.branchId!)
      // Ghi sổ (giao dịch riêng của bộ ghi sổ) trong lúc giữ khóa dòng phiếu chuyển; id phiếu thu sinh sẵn → không trùng.
      const r: PostResult = await this.docs.postCash(a, t.receive_doc_id as string, {
        docType: 'PT',
        fundId: toCash,
        voucherTypeId: inType,
        amount: toD(t.amount as string).toString(),
        partnerType: 'OTHER',
        payerPayeeName: `Chi nhánh ${fromName}`,
        businessResult: false,
        note: `${t.code as string}: nhận tiền từ ${fromName}${t.note ? ` — ${t.note as string}` : ''}`,
        relatedDocType: BRANCH_TRANSFER_DOC,
        relatedDocId: id,
      })
      await tx.query(
        `UPDATE fund_branch_transfers SET status = 'RECEIVED', to_fund_id = $2, received_by = $3, received_at = $4, updated_at = now()
         WHERE id = $1`,
        [id, toCash, a.userId, r.txnTime],
      )
    })
    return this.get(id)
  }

  /** Hủy phiếu đang chuyển (ở chi nhánh gửi): phiếu chi ghi đảo tại ngày hủy, tiền về lại quỹ gửi. */
  async cancel(a: AuthContext, key: string, id: string, reason: string): Promise<BranchTransferDto> {
    this.need(a, 'cashbook.voucher.cancel')
    await withTx(this.pool, async (tx) => {
      const t = (await tx.query(`SELECT * FROM fund_branch_transfers WHERE id = $1 FOR UPDATE`, [id])).rows[0]
      if (!t) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu chuyển tiền')
      if (t.from_branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Đổi sang chi nhánh gửi để hủy phiếu')
      if (t.status === 'CANCELLED') return
      const received = await tx.query(`SELECT 1 FROM cash_docs WHERE id = $1`, [t.receive_doc_id])
      if (t.status === 'RECEIVED' || received.rows[0])
        throw new DomainError(
          'VALIDATION_FAILED',
          `Phiếu ${t.code as string} đã được nhận — muốn trả lại thì lập phiếu chuyển ngược về`,
        )
      await this.docs.cancel(a, key, 'PC', t.send_doc_id as string, reason, true)
      await tx.query(
        `UPDATE fund_branch_transfers SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = now(), cancel_reason = $3,
           updated_at = now() WHERE id = $1`,
        [id, a.userId, reason],
      )
    })
    return this.get(id)
  }

  /** Chi nhánh người này được xem sổ quỹ trong danh sách id (giữ thứ tự; thiếu quyền → bỏ). */
  async viewableBranches(a: AuthContext, ids: string[]): Promise<string[]> {
    const out: string[] = []
    for (const id of ids) {
      if (id === a.branchId) {
        if (a.permissions.has('cashbook.fund.view')) out.push(id)
        continue
      }
      const acc = await this.perms.branchAccess(this.pool, a.userId, id, a.isOwner)
      if (acc.member && acc.permissions.has('cashbook.fund.view')) out.push(id)
    }
    return out
  }
}
