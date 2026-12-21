/**
 * Khách hàng (06 D1): riêng từng chi nhánh (QĐ-09), SĐT không trùng trong chi nhánh, mã KH000001 duy nhất toàn hệ thống.
 * Khách lẻ = không chọn khách (QĐ-13) — không có hồ sơ dùng chung. Công nợ / chỉ số đọc qua PartnerQuery (posting-engine).
 */
import { Inject, Injectable } from '@nestjs/common'
import ExcelJS from 'exceljs'
import { DomainError } from '@kiot/contracts'
import { businessDate, sheetNumber, toD } from '@kiot/domain-core'
import { type CustomerStatsView, PartnerQuery } from '@kiot/posting-engine'
import { maskPhone } from './phone-mask'
import { DB_POOL, type DbClient, type DbPool } from '../../db.provider'
import { assertPartnerDeletable } from './delete-rule'
import {
  AuditService,
  type AuthContext,
  type Page,
  PlatformCodes,
  SettingsService,
  decodeCursor,
  encodeCursor,
  newId,
  idList,
  pageLimit,
  textMatchSql,
  assertXlsxSafe,
} from '../platform'

/**
 * Cột DATE: thư viện pg dựng Date lúc 0 giờ theo múi giờ MÁY CHỦ (chạy thật TZ=Asia/Ho_Chi_Minh) → đọc bằng giờ địa phương.
 * `toISOString()` (giờ UTC) lùi 1 ngày (ngày sinh 20/05 hiện 19/05 — tìm thấy khi chạy e2e, CR-044).
 */
/** 'YYYY-MM-DD' là ngày có thật (31/02 → sai). */
function isRealYmd(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!))
  return d.toISOString().slice(0, 10) === s
}

function localYmd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export interface CustomerInput {
  code?: string
  name: string
  phone?: string | null
  subPhone?: string | null
  email?: string | null
  birthDate?: string | null
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | null
  type?: 'PERSON' | 'ORGANIZATION'
  organization?: string | null
  taxCode?: string | null
  idNumber?: string | null
  passport?: string | null
  facebook?: string | null
  address?: string | null
  area?: string | null
  ward?: string | null
  einvoiceInfo?: Record<string, string> | null
  ownerUserId?: string | null
  debtLimit?: string | null
  debtDaysLimit?: number | null
  groupIds?: string[]
  note?: string | null
}

export interface CustomerDto {
  id: string
  code: string
  branchId: string
  branchName: string
  name: string
  phone: string | null
  subPhone: string | null
  email: string | null
  birthDate: string | null
  gender: 'MALE' | 'FEMALE' | 'OTHER' | null
  type: 'PERSON' | 'ORGANIZATION'
  organization: string | null
  taxCode: string | null
  idNumber: string | null
  passport: string | null
  facebook: string | null
  address: string | null
  area: string | null
  ward: string | null
  einvoiceInfo: Record<string, string> | null
  ownerUserId: string | null
  ownerName: string | null
  debtLimit: string | null
  debtDaysLimit: number | null
  groupIds: string[]
  groupNames: string[]
  note: string | null
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
  createdAt: string
  /** Nợ hiện tại (âm = cửa hàng giữ tiền của khách). */
  debt: string
  unallocatedCredit: string
  points: string
  totalPoints: string
  totalInvoiced: string
  totalNet: string
  invoiceCount: number
  lastPurchaseAt: string | null
  oldestOpenDebtAt: string | null
}

const SELECT = `SELECT c.*, b.name AS branch_name, u.display_name AS owner_name,
  COALESCE((SELECT json_agg(json_build_object('id', g.id, 'name', g.name) ORDER BY g.name)
            FROM customer_group_members m JOIN customer_groups g ON g.id = m.group_id
            WHERE m.customer_id = c.id AND NOT m.removed AND g.deleted_at IS NULL), '[]'::json) AS groups
  FROM customers c JOIN branches b ON b.id = c.branch_id LEFT JOIN users u ON u.id = c.owner_user_id`

const toDto = (x: Record<string, unknown>, st: CustomerStatsView): CustomerDto => {
  const groups = x.groups as { id: string; name: string }[]
  return {
    id: x.id as string,
    code: x.code as string,
    branchId: x.branch_id as string,
    branchName: x.branch_name as string,
    name: x.name as string,
    phone: (x.phone as string) ?? null,
    subPhone: (x.sub_phone as string) ?? null,
    email: (x.email as string) ?? null,
    birthDate: x.birth_date ? localYmd(x.birth_date as Date) : null,
    gender: (x.gender as CustomerDto['gender']) ?? null,
    type: x.type as CustomerDto['type'],
    organization: (x.organization as string) ?? null,
    taxCode: (x.tax_code as string) ?? null,
    idNumber: (x.id_number as string) ?? null,
    passport: (x.passport as string) ?? null,
    facebook: (x.facebook as string) ?? null,
    address: (x.address as string) ?? null,
    area: (x.area as string) ?? null,
    ward: (x.ward as string) ?? null,
    einvoiceInfo: (x.einvoice_info as Record<string, string>) ?? null,
    ownerUserId: (x.owner_user_id as string) ?? null,
    ownerName: (x.owner_name as string) ?? null,
    debtLimit: x.debt_limit === null ? null : toD(x.debt_limit as string).toString(),
    debtDaysLimit: (x.debt_days_limit as number) ?? null,
    groupIds: groups.map((g) => g.id),
    groupNames: groups.map((g) => g.name),
    note: (x.note as string) ?? null,
    status: x.status as CustomerDto['status'],
    deleted: x.deleted_at !== null,
    createdAt: (x.created_at as Date).toISOString(),
    debt: st.debt.toString(),
    unallocatedCredit: st.unallocatedCredit.toString(),
    points: st.points.toString(),
    totalPoints: st.totalPoints.toString(),
    totalInvoiced: st.totalInvoiced.toString(),
    totalNet: st.totalNet.toString(),
    invoiceCount: st.invoiceCount,
    lastPurchaseAt: st.lastPurchaseAt?.toISOString() ?? null,
    oldestOpenDebtAt: st.oldestOpenDebtAt?.toISOString() ?? null,
  }
}
export const normPhone = (p?: string | null) => (p ? p.replace(/[\s.-]/g, '') : null) || null

export interface CustomerListQuery {
  q?: string
  groupId?: string
  ownerUserId?: string
  status?: string
  withDebt?: boolean
  /** Vòng 6 (KV-035): sắp xếp (mặc định mới tạo lên đầu), lọc ngày tạo, sinh nhật, giới tính, loại khách, nợ / tổng bán từ – tới. */
  sort?: 'created' | 'code' | 'name'
  createdFrom?: string
  createdTo?: string
  birthMonth?: string
  gender?: string
  type?: string
  debtFrom?: string
  debtTo?: string
  netFrom?: string
  netTo?: string
  /** Lọc nhiều điều kiện (như KiotViet): người tạo (1 hoặc nhiều), ngày giao dịch cuối, số ngày nợ từ – tới. */
  createdBy?: string
  lastFrom?: string
  lastTo?: string
  debtDaysFrom?: string
  debtDaysTo?: string
  cursor?: string
  limit?: string
}

/** Mốc 0 giờ (UTC) của ngày theo giờ Việt Nam — để so ngày, không để tính tiền. */
function vnDay(d: Date): number {
  return Date.parse(new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10))
}

@Injectable()
export class CustomersService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly codes: PlatformCodes,
    private readonly settings: SettingsService,
  ) {}

  async withStats(
    rows: Record<string, unknown>[],
    db: DbPool | DbClient = this.pool,
  ): Promise<CustomerDto[]> {
    const st = await PartnerQuery.customerStats(
      db,
      rows.map((r) => r.id as string),
    )
    return rows.map((r) => toDto(r, st.get(r.id as string)!))
  }

  /**
   * Danh sách theo chi nhánh (branchIds: 1 hoặc nhiều — người có quyền xem chi nhánh khác).
   * Chế độ người phụ trách (owner_manager_mode): người không phải chủ chỉ thấy khách của mình / chưa có người phụ trách,
   * riêng tìm ĐÚNG số điện thoại vẫn ra (để bán được).
   */
  async list(
    a: AuthContext,
    branchIds: string[],
    q: CustomerListQuery,
  ): Promise<Page<CustomerDto> & { total?: number; sums?: Record<string, string> }> {
    const limit = pageLimit(q.limit)
    const cur = decodeCursor<{ i: number }>(q.cursor)
    const owners = await this.visibleOwners(a)
    const order =
      q.sort === 'code' ? 'c.code, c.id' : q.sort === 'name' ? 'c.name, c.id' : 'c.created_at DESC, c.id DESC'
    // B1: id mọi khách khớp bộ lọc theo cột của khách (thứ tự đã sắp).
    const r = await this.pool.query<{ id: string }>(
      `SELECT c.id FROM customers c WHERE c.branch_id = ANY($1::uuid[]) AND c.deleted_at IS NULL AND c.merged_into_id IS NULL
         AND ($2::text IS NULL OR ${textMatchSql(['c.code', 'c.name', 'c.phone', 'c.sub_phone'], '$2')})
         AND ($3::uuid[] IS NULL OR EXISTS (SELECT 1 FROM customer_group_members m WHERE m.customer_id = c.id AND m.group_id = ANY($3) AND NOT m.removed))
         AND ($4::uuid[] IS NULL OR c.owner_user_id = ANY($4))
         AND ($5::text IS NULL OR $5 = 'ALL' OR c.status = $5)
         AND ($6::uuid[] IS NULL OR c.owner_user_id IS NULL OR c.owner_user_id = ANY($6) OR c.phone = $2)
         AND ($7::date IS NULL OR (c.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $7)
         AND ($8::date IS NULL OR (c.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $8)
         AND ($9::int IS NULL OR EXTRACT(MONTH FROM c.birth_date) = $9)
         AND ($10::text IS NULL OR c.gender = $10)
         AND ($11::text IS NULL OR c.type = $11)
         AND ($12::uuid[] IS NULL OR c.created_by = ANY($12))
       ORDER BY ${order}`,
      [
        branchIds,
        q.q?.trim() || null,
        idList(q.groupId),
        idList(q.ownerUserId),
        q.status ?? 'ACTIVE',
        owners,
        q.createdFrom || null,
        q.createdTo || null,
        q.birthMonth ? Number.parseInt(q.birthMonth, 10) : null,
        q.gender || null,
        q.type || null,
        idList(q.createdBy),
      ],
    )
    // B2: lọc theo chỉ số (nợ, tổng bán trừ trả) — đọc qua PartnerQuery của bộ ghi sổ.
    let ids = r.rows.map((x) => x.id)
    const byStats =
      q.withDebt ||
      q.debtFrom ||
      q.debtTo ||
      q.netFrom ||
      q.netTo ||
      q.lastFrom ||
      q.lastTo ||
      q.debtDaysFrom ||
      q.debtDaysTo
    const first = !cur
    const st = byStats || first ? await PartnerQuery.customerStats(this.pool, ids) : null
    if (st && byStats) {
      const inRange = (v: ReturnType<typeof toD>, from?: string, to?: string) =>
        (!from || v.gte(from)) && (!to || v.lte(to))
      // Ngày giao dịch cuối / số ngày nợ tính theo ngày Việt Nam (như cột "Số ngày nợ").
      const today = vnDay(new Date())
      // Hai mốc đều là 0 giờ UTC nên hiệu chia hết cho 1 ngày.
      const days = (d: Date | null) => (d ? (today - vnDay(d)) / 86_400_000 : null)
      const dayIn = (d: Date | null, from?: string, to?: string) => {
        if (!from && !to) return true
        if (!d) return false
        const k = vnDay(d)
        return (!from || k >= Date.parse(from)) && (!to || k <= Date.parse(to))
      }
      const intIn = (n: number | null, from?: string, to?: string) => {
        if (!from && !to) return true
        if (n === null) return false
        return (!from || n >= Number.parseInt(from, 10)) && (!to || n <= Number.parseInt(to, 10))
      }
      ids = ids.filter((id) => {
        const x = st.get(id)!
        return (
          (!q.withDebt || !x.debt.isZero()) &&
          inRange(x.debt, q.debtFrom, q.debtTo) &&
          inRange(x.totalNet, q.netFrom, q.netTo) &&
          dayIn(x.lastPurchaseAt, q.lastFrom, q.lastTo) &&
          intIn(x.debt.gt(0) ? days(x.oldestOpenDebtAt) : null, q.debtDaysFrom, q.debtDaysTo)
        )
      })
    }
    const start = cur?.i ?? 0
    const pageIds = ids.slice(start, start + limit)
    const rows = pageIds.length
      ? (await this.pool.query(`${SELECT} WHERE c.id = ANY($1::uuid[])`, [pageIds])).rows
      : []
    const pos = new Map(pageIds.map((id, k) => [id, k]))
    rows.sort((x, y) => pos.get(x.id as string)! - pos.get(y.id as string)!)
    const items = await this.withStats(rows)
    let sums: Record<string, string> | undefined
    if (st && first) {
      let debt = toD(0)
      let invoiced = toD(0)
      let net = toD(0)
      for (const id of ids) {
        const x = st.get(id)!
        debt = debt.plus(x.debt)
        invoiced = invoiced.plus(x.totalInvoiced)
        net = net.plus(x.totalNet)
      }
      sums = { debt: debt.toString(), totalInvoiced: invoiced.toString(), totalNet: net.toString() }
    }
    return {
      items,
      nextCursor: start + limit < ids.length ? encodeCursor({ i: start + limit }) : null,
      ...(first ? { total: ids.length, sums } : {}),
    }
  }

  private async checkRequired(b: CustomerInput): Promise<void> {
    const req = await this.settings.get<string[]>('customer_required_fields')
    if (!Array.isArray(req) || !req.length) return
    const filled: Record<string, boolean> = {
      phone: !!b.phone?.trim(),
      email: !!b.email?.trim(),
      gender: !!b.gender,
      birthDate: !!b.birthDate,
      address: !!b.address?.trim(),
      group: !!b.groupIds?.length,
    }
    const LABEL: Record<string, string> = {
      phone: 'Điện thoại',
      email: 'Email',
      gender: 'Giới tính',
      birthDate: 'Ngày sinh',
      address: 'Địa chỉ',
      group: 'Nhóm khách',
    }
    const missing = req.filter((f) => !filled[f]).map((f) => LABEL[f] ?? f)
    if (missing.length)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Thiếu thông tin bắt buộc khi tạo khách: ${missing.join(', ')}`,
      )
  }

  /**
   * Chế độ người phụ trách: null = thấy mọi khách; mảng = chỉ khách chưa có người phụ trách hoặc do những người này phụ trách
   * (mình + nhân viên được chọn ở tab "Phân quyền khác"; có quyền mà không chọn ai = Tất cả).
   */
  async visibleOwners(a: AuthContext): Promise<string[] | null> {
    if (a.isOwner || !(await this.settings.get<boolean>('owner_manager_mode'))) return null
    if (!a.permissions.has('partners.customer.other_staff')) return [a.userId]
    const r = await this.pool.query<{ t: string }>(
      `SELECT target_user_id AS t FROM user_customer_staff_scopes WHERE user_id = $1`,
      [a.userId],
    )
    return r.rows.length ? [a.userId, ...r.rows.map((x) => x.t)] : null
  }

  /** Mở chi tiết khách: cùng quy tắc với danh sách. */
  async assertVisible(a: AuthContext, c: { ownerUserId?: string | null }): Promise<void> {
    if (!c.ownerUserId) return
    const owners = await this.visibleOwners(a)
    if (owners && !owners.includes(c.ownerUserId))
      throw new DomainError(
        'PERMISSION_DENIED',
        'Khách hàng do nhân viên khác phụ trách — cần quyền "Xem khách hàng do nhân viên khác phụ trách"',
      )
  }

  async get(id: string, db: DbPool | DbClient = this.pool): Promise<CustomerDto> {
    const r = await db.query(`${SELECT} WHERE c.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy khách hàng')
    return (await this.withStats(r.rows, db))[0]!
  }

  private async checkPhone(db: DbClient, branchId: string, phone: string | null, exceptId?: string) {
    if (!phone) return
    const r = await db.query(
      `SELECT code, name FROM customers WHERE branch_id = $1 AND phone = $2 AND deleted_at IS NULL
         AND id <> COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000')`,
      [branchId, phone, exceptId ?? null],
    )
    if (r.rows[0])
      throw new DomainError(
        'DUPLICATE_PHONE',
        `SĐT ${phone} đã có ở khách ${r.rows[0].code} — ${r.rows[0].name} (cùng chi nhánh)`,
        { code: r.rows[0].code },
      )
  }

  private check(b: CustomerInput) {
    if (b.debtLimit !== undefined && b.debtLimit !== null && toD(b.debtLimit).isNegative())
      throw new DomainError('VALIDATION_FAILED', 'Hạn mức nợ không được âm')
    // CR-045: tên toàn khoảng trắng → trống; ngày sinh phải là ngày có thật, không ở tương lai.
    if (typeof b.name === 'string') {
      b.name = b.name.trim()
      if (!b.name) throw new DomainError('VALIDATION_FAILED', 'Tên khách hàng không được để trống')
    }
    if (b.birthDate) {
      if (!isRealYmd(b.birthDate))
        throw new DomainError('VALIDATION_FAILED', `Ngày sinh ${b.birthDate} không có thật`)
      if (b.birthDate > businessDate(new Date()))
        throw new DomainError('VALIDATION_FAILED', 'Ngày sinh không được sau ngày hôm nay')
    }
  }

  private async setGroups(tx: DbClient, id: string, groupIds: string[], branchId: string) {
    // Thêm tay → luôn ở trong nhóm; gỡ tay → đánh dấu removed (không tự thêm lại).
    const cur = await tx.query<{ group_id: string; removed: boolean }>(
      `SELECT group_id, removed FROM customer_group_members WHERE customer_id = $1`,
      [id],
    )
    const want = new Set(groupIds)
    // CR-058 (P2): nhóm thêm mới phải còn tồn tại và áp dụng cho chi nhánh của khách (nhóm có thể mang chiết khấu).
    const had = new Set(cur.rows.filter((c) => !c.removed).map((c) => c.group_id))
    const added = groupIds.filter((g) => !had.has(g))
    if (added.length) {
      const ok = await tx.query<{ id: string }>(
        `SELECT id FROM customer_groups WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL
           AND (branch_scope IS NULL OR cardinality(branch_scope) = 0 OR $2::uuid = ANY(branch_scope))`,
        [added, branchId],
      )
      if (ok.rowCount !== new Set(added).size)
        throw new DomainError(
          'VALIDATION_FAILED',
          'Nhóm khách không tồn tại hoặc không áp dụng cho chi nhánh này',
        )
    }
    for (const g of groupIds)
      await tx.query(
        `INSERT INTO customer_group_members(group_id, customer_id, source) VALUES ($1,$2,'MANUAL')
         ON CONFLICT (group_id, customer_id) DO UPDATE SET source = 'MANUAL', removed = false`,
        [g, id],
      )
    for (const c of cur.rows)
      if (!want.has(c.group_id) && !c.removed)
        await tx.query(
          `UPDATE customer_group_members SET removed = true, source = 'MANUAL' WHERE group_id = $1 AND customer_id = $2`,
          [c.group_id, id],
        )
  }

  async create(
    tx: DbClient,
    a: AuthContext,
    branchId: string,
    b: CustomerInput,
    o: { bulk?: boolean; id?: string } = {},
  ): Promise<string> {
    this.check(b)
    // CR-050 bước 5: trường bắt buộc khi tạo khách (thiết lập) — không áp cho nhập file / khách tạm của máy bán offline.
    if (!o.bulk && !o.id) await this.checkRequired(b)
    const phone = normPhone(b.phone)
    await this.checkPhone(tx, branchId, phone)
    // S19 (CR-015): khách tạm của máy bán offline giữ id = client_uuid máy đã sinh.
    const id = o.id ?? newId()
    const code = b.code?.trim() || (await this.codes.next(tx, 'KH'))
    await tx.query(
      `INSERT INTO customers(id, code, branch_id, name, phone, sub_phone, email, birth_date, gender, type, organization, tax_code,
         id_number, passport, address, area, ward, einvoice_info, owner_user_id, debt_limit, debt_days_limit, note, created_by, updated_by, facebook)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$23,$24)`,
      [
        id,
        code,
        branchId,
        b.name.trim(),
        phone,
        normPhone(b.subPhone),
        b.email ?? null,
        b.birthDate || null,
        b.gender ?? null,
        b.type ?? 'PERSON',
        b.organization ?? null,
        b.taxCode ?? null,
        b.idNumber ?? null,
        b.passport ?? null,
        b.address ?? null,
        b.area ?? null,
        b.ward ?? null,
        b.einvoiceInfo ? JSON.stringify(b.einvoiceInfo) : null,
        b.ownerUserId ?? null,
        b.debtLimit || null,
        b.debtDaysLimit ?? null,
        b.note ?? null,
        a.userId,
        b.facebook?.trim() || null,
      ],
    )
    if (b.groupIds?.length) await this.setGroups(tx, id, b.groupIds, branchId)
    if (!o.bulk)
      await this.audit.write(tx, a, {
        module: 'partners',
        action: 'CREATE',
        entityType: 'customer',
        entityId: id,
        entityCode: code,
        branchId,
        after: b,
      })
    return id
  }

  async update(tx: DbClient, a: AuthContext, id: string, b: CustomerInput): Promise<void> {
    this.check(b)
    const before = await this.get(id, tx)
    if (before.deleted) throw new DomainError('NOT_FOUND', 'Khách hàng đã bị xóa')
    const phone = b.phone === undefined ? before.phone : normPhone(b.phone)
    await this.checkPhone(tx, before.branchId, phone, id)
    const v = <K extends keyof CustomerInput>(k: K, cur: unknown) => (b[k] === undefined ? cur : b[k])
    await tx.query(
      `UPDATE customers SET name = $2, phone = $3, sub_phone = $4, email = $5, birth_date = $6, gender = $7, type = $8,
         organization = $9, tax_code = $10, id_number = $11, passport = $12, address = $13, area = $14, ward = $15,
         einvoice_info = $16, owner_user_id = $17, debt_limit = $18, debt_days_limit = $19, note = $20, updated_by = $21,
         facebook = $22, updated_at = now() WHERE id = $1`,
      [
        id,
        b.name.trim(),
        phone,
        b.subPhone === undefined ? before.subPhone : normPhone(b.subPhone),
        v('email', before.email),
        v('birthDate', before.birthDate) || null,
        v('gender', before.gender),
        v('type', before.type),
        v('organization', before.organization),
        v('taxCode', before.taxCode),
        v('idNumber', before.idNumber),
        v('passport', before.passport),
        v('address', before.address),
        v('area', before.area),
        v('ward', before.ward),
        b.einvoiceInfo === undefined
          ? before.einvoiceInfo && JSON.stringify(before.einvoiceInfo)
          : b.einvoiceInfo && JSON.stringify(b.einvoiceInfo),
        v('ownerUserId', before.ownerUserId),
        v('debtLimit', before.debtLimit) || null,
        v('debtDaysLimit', before.debtDaysLimit),
        v('note', before.note),
        a.userId,
        (v('facebook', before.facebook) as string | null)?.trim() || null,
      ],
    )
    if (b.groupIds) await this.setGroups(tx, id, b.groupIds, before.branchId)
    await this.audit.write(tx, a, {
      module: 'partners',
      action: 'UPDATE',
      entityType: 'customer',
      entityId: id,
      entityCode: before.code,
      branchId: before.branchId,
      before,
      after: b,
    })
  }

  async setStatus(tx: DbClient, a: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<void> {
    const c = await this.get(id, tx)
    await tx.query(`UPDATE customers SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
      id,
      status,
      a.userId,
    ])
    await this.audit.write(tx, a, {
      module: 'partners',
      action: status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'customer',
      entityId: id,
      entityCode: c.code,
      branchId: c.branchId,
    })
  }

  /** Xóa = ẩn, giữ giao dịch; tên hiện "{DEL}". SĐT được giải phóng (chỉ kiểm SĐT trùng trên khách chưa xóa). */
  async remove(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const c = await this.get(id, tx)
    await assertPartnerDeletable(tx, 'CUSTOMER', id, c.code) // CR-044
    await tx.query(
      `UPDATE customers SET deleted_at = now(), status = 'INACTIVE', name = name || ' {DEL}', updated_by = $2, updated_at = now()
       WHERE id = $1`,
      [id, a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'partners',
      action: 'DELETE',
      entityType: 'customer',
      entityId: id,
      entityCode: c.code,
      branchId: c.branchId,
      // CR-058: lịch sử xóa khách không lưu SĐT đủ số (ai xem lịch sử thao tác cũng thấy).
      before: { ...c, phone: maskPhone(c.phone), subPhone: maskPhone(c.subPhone) },
    })
  }

  // ───────────── Import / export ─────────────
  static readonly COLUMNS = [
    'Mã khách hàng',
    'Tên khách hàng',
    'Điện thoại',
    'SĐT phụ',
    'Email',
    'Ngày sinh',
    'Giới tính',
    'Loại khách',
    'Công ty',
    'Mã số thuế',
    'Địa chỉ',
    'Khu vực',
    'Phường/Xã',
    'Nhóm khách',
    'Hạn mức nợ',
    'Ghi chú',
  ] as const

  async export(a: AuthContext, branchIds: string[], q: CustomerListQuery): Promise<Buffer> {
    const items: CustomerDto[] = []
    let cursor: string | undefined
    do {
      const p = await this.list(a, branchIds, { ...q, cursor, limit: '500' })
      items.push(...p.items)
      cursor = p.nextCursor ?? undefined
    } while (cursor)
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Khách hàng')
    ws.addRow([...CustomersService.COLUMNS, 'Chi nhánh', 'Nợ hiện tại', 'Tổng bán', 'Điểm', 'Trạng thái'])
    ws.getRow(1).font = { bold: true }
    for (const c of items)
      ws.addRow([
        c.code,
        c.name,
        c.phone ?? '',
        c.subPhone ?? '',
        c.email ?? '',
        c.birthDate ?? '',
        c.gender === 'MALE' ? 'Nam' : c.gender === 'FEMALE' ? 'Nữ' : '',
        c.type === 'ORGANIZATION' ? 'Tổ chức' : 'Cá nhân',
        c.organization ?? '',
        c.taxCode ?? '',
        c.address ?? '',
        c.area ?? '',
        c.ward ?? '',
        c.groupNames.join(', '),
        c.debtLimit ?? '',
        c.note ?? '',
        c.branchName,
        c.debt,
        c.totalInvoiced,
        c.points,
        c.status === 'ACTIVE' ? 'Đang hoạt động' : 'Ngừng',
      ])
    ws.columns.forEach((c) => (c.width = 18))
    return Buffer.from(await wb.xlsx.writeBuffer())
  }

  /** Import vào chi nhánh đang làm việc: có mã → cập nhật, chưa có → thêm. Lỗi bất kỳ → không ghi dòng nào. */
  async import(a: AuthContext, branchId: string, buf: Buffer): Promise<{ created: number; updated: number }> {
    assertXlsxSafe(buf)
    const wb = new ExcelJS.Workbook()
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer)
    } catch {
      throw new DomainError('VALIDATION_FAILED', 'File không đúng định dạng Excel (.xlsx)')
    }
    const ws = wb.worksheets[0]
    if (!ws) throw new DomainError('VALIDATION_FAILED', 'File không có trang dữ liệu')
    const cell = (v: ExcelJS.CellValue) =>
      v === null || v === undefined
        ? ''
        : v instanceof Date
          ? v.toISOString().slice(0, 10)
          : typeof v === 'object' && 'text' in v
            ? String(v.text)
            : String(v).trim()
    const header = (ws.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(cell)
    const col = (n: string) => header.indexOf(n) + 1
    if (!col('Tên khách hàng'))
      throw new DomainError('VALIDATION_FAILED', 'Thiếu cột "Tên khách hàng" — dùng file xuất ra làm mẫu')
    const rows: { row: number; data: CustomerInput; groups: string[] }[] = []
    const errors: { row: number; message: string }[] = []
    ws.eachRow((r, n) => {
      if (n === 1) return
      const g = (name: string) => (col(name) ? cell(r.getCell(col(name)).value) : '')
      if (!g('Tên khách hàng') && !g('Mã khách hàng')) return
      if (!g('Tên khách hàng')) errors.push({ row: n, message: 'Thiếu tên khách hàng' })
      const limit = (col('Hạn mức nợ') ? sheetNumber(r.getCell(col('Hạn mức nợ')).value) : null) ?? '' // CR-044
      if (limit && !/^\d+$/.test(limit)) errors.push({ row: n, message: 'Hạn mức nợ phải là số nguyên đồng' })
      const gt = g('Giới tính').toLowerCase()
      rows.push({
        row: n,
        groups: g('Nhóm khách')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        data: {
          code: g('Mã khách hàng') || undefined,
          name: g('Tên khách hàng'),
          phone: g('Điện thoại') || null,
          subPhone: g('SĐT phụ') || null,
          email: g('Email') || null,
          birthDate: g('Ngày sinh') || null,
          gender: gt === 'nam' ? 'MALE' : gt === 'nữ' || gt === 'nu' ? 'FEMALE' : null,
          type: g('Loại khách').toLowerCase().startsWith('tổ chức') ? 'ORGANIZATION' : 'PERSON',
          organization: g('Công ty') || null,
          taxCode: g('Mã số thuế') || null,
          address: g('Địa chỉ') || null,
          area: g('Khu vực') || null,
          ward: g('Phường/Xã') || null,
          debtLimit: limit || null,
          note: g('Ghi chú') || null,
        },
      })
    })
    const c = await this.pool.connect()
    try {
      await c.query('BEGIN')
      let created = 0
      let updated = 0
      for (const r of rows) {
        try {
          await c.query('SAVEPOINT r')
          const groupIds: string[] = []
          for (const gname of r.groups) {
            let gid = (
              await c.query(
                `SELECT id FROM customer_groups WHERE lower(name) = lower($1) AND deleted_at IS NULL`,
                [gname],
              )
            ).rows[0]?.id as string | undefined
            if (!gid) {
              gid = newId()
              await c.query(
                `INSERT INTO customer_groups(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`,
                [gid, gname, a.userId],
              )
              // CR-058 (P3): nhóm tự tạo khi nhập Excel cũng ghi lịch sử thao tác.
              await this.audit.write(c, a, {
                module: 'partners',
                action: 'CREATE',
                entityType: 'customer_group',
                entityId: gid,
                entityCode: gname,
                after: { name: gname, source: 'import' },
              })
            }
            groupIds.push(gid)
          }
          const ex = r.data.code
            ? (
                await c.query(
                  `SELECT id, branch_id FROM customers WHERE lower(code) = lower($1) AND deleted_at IS NULL`,
                  [r.data.code],
                )
              ).rows[0]
            : undefined
          const data = { ...r.data, ...(groupIds.length ? { groupIds } : {}) }
          if (ex) {
            if (ex.branch_id !== branchId)
              throw new DomainError('BRANCH_SCOPE_DENIED', `Mã ${r.data.code} thuộc chi nhánh khác`)
            await this.update(c, a, ex.id, data)
            updated++
          } else {
            await this.create(c, a, branchId, data, { bulk: true })
            created++
          }
          await c.query('RELEASE SAVEPOINT r')
        } catch (e) {
          await c.query('ROLLBACK TO SAVEPOINT r').catch(() => {})
          errors.push({
            row: r.row,
            message:
              e instanceof DomainError
                ? e.message
                : (e as { code?: string }).code === '23505'
                  ? 'Trùng mã khách hàng'
                  : 'Dữ liệu không hợp lệ',
          })
        }
      }
      if (errors.length) {
        errors.sort((x, y) => x.row - y.row)
        throw new DomainError('VALIDATION_FAILED', `File có ${errors.length} lỗi — chưa ghi dòng nào`, {
          errors,
        })
      }
      await this.audit.write(c, a, {
        module: 'partners',
        action: 'CREATE',
        entityType: 'customer_import',
        branchId,
        after: { created, updated },
      })
      await c.query('COMMIT')
      return { created, updated }
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      c.release()
    }
  }
}
