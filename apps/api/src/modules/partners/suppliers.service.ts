/**
 * Nhà cung cấp (05 D2): riêng từng chi nhánh (QĐ-09), SĐT không trùng trong chi nhánh, mã NCC000001 duy nhất toàn hệ thống.
 * Công nợ / lịch sử đọc qua PartnerQuery (posting-engine) — không đọc thẳng bảng sổ.
 */
import { Inject, Injectable } from '@nestjs/common'
import ExcelJS from 'exceljs'
import { DomainError } from '@kiot/contracts'
import { type Decimal, toD } from '@kiot/domain-core'
import { PartnerQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool } from '../../db.provider'
import { assertPartnerDeletable } from './delete-rule'
import { canSeeDebt, maskPartner } from './phone-mask'
import {
  AuditService,
  type AuthContext,
  PlatformCodes,
  decodeCursor,
  encodeCursor,
  newId,
  pageLimit,
  type Page,
  textMatchSql,
  assertXlsxSafe,
} from '../platform'

export interface SupplierInput {
  code?: string
  name: string
  phone?: string | null
  email?: string | null
  address?: string | null
  area?: string | null
  ward?: string | null
  organization?: string | null
  taxCode?: string | null
  contactName?: string | null
  groupId?: string | null
  paymentTermsDays?: number | null
  note?: string | null
}
export interface SupplierDto {
  id: string
  code: string
  branchId: string
  name: string
  phone: string | null
  email: string | null
  address: string | null
  area: string | null
  ward: string | null
  organization: string | null
  taxCode: string | null
  contactName: string | null
  groupId: string | null
  groupName: string | null
  paymentTermsDays: number | null
  note: string | null
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
  debt: string
  unallocatedCredit: string
  /** H10 (KV-051): tổng mua, tổng mua trừ trả hàng nhập, ngày tạo. */
  totalPurchased: string
  totalNet: string
  createdAt: string
}

const toDto = (x: Record<string, unknown>): SupplierDto => ({
  id: x.id as string,
  code: x.code as string,
  branchId: x.branch_id as string,
  name: x.name as string,
  phone: (x.phone as string) ?? null,
  email: (x.email as string) ?? null,
  address: (x.address as string) ?? null,
  area: (x.area as string) ?? null,
  ward: (x.ward as string) ?? null,
  organization: (x.organization as string) ?? null,
  taxCode: (x.tax_code as string) ?? null,
  contactName: (x.contact_name as string) ?? null,
  groupId: (x.group_id as string) ?? null,
  groupName: (x.group_name as string) ?? null,
  paymentTermsDays: (x.payment_terms_days as number) ?? null,
  note: (x.note as string) ?? null,
  status: x.status as SupplierDto['status'],
  deleted: x.deleted_at !== null,
  debt: '0',
  unallocatedCredit: '0',
  totalPurchased: '0',
  totalNet: '0',
  createdAt: (x.created_at as Date).toISOString(),
})

const SELECT = `SELECT s.*, g.name AS group_name FROM suppliers s LEFT JOIN supplier_groups g ON g.id = s.group_id`
const normPhone = (p?: string | null) => (p ? p.replace(/[\s.-]/g, '') : null) || null

@Injectable()
export class SuppliersService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly codes: PlatformCodes,
  ) {}

  private async withDebt(list: SupplierDto[]): Promise<SupplierDto[]> {
    const bal = await PartnerQuery.supplierBalances(
      this.pool,
      list.map((s) => s.id),
    )
    for (const s of list) {
      const b = bal.get(s.id)!
      s.debt = b.debt.toString()
      s.unallocatedCredit = b.unallocatedCredit.toString()
    }
    return this.withTotals(list)
  }

  /**
   * Danh sách theo chi nhánh. H10 (KV-051): tổng số NCC + dòng tổng (nợ, tổng mua, tổng mua trừ trả) ở trang đầu,
   * lọc nợ / tổng mua từ – tới, sắp xếp. Tổng mua đọc từ phiếu nhập / trả hàng nhập đã hoàn thành (chỉ đọc).
   */
  async list(
    branchId: string,
    q: {
      q?: string
      groupId?: string
      status?: string
      withDebt?: boolean
      debtFrom?: string
      debtTo?: string
      purchasedFrom?: string
      purchasedTo?: string
      sort?: 'code' | 'name' | 'created'
      cursor?: string
      limit?: string
    },
  ): Promise<Page<SupplierDto> & { total?: number; sums?: Record<string, string> }> {
    const limit = pageLimit(q.limit)
    const cur = decodeCursor<{ i: number }>(q.cursor)
    const order =
      q.sort === 'name'
        ? 's.name, s.id'
        : q.sort === 'created'
          ? 's.created_at DESC, s.id DESC'
          : 's.code, s.id'
    const r = await this.pool.query<{ id: string }>(
      `SELECT s.id FROM suppliers s WHERE s.branch_id = $1 AND s.deleted_at IS NULL
         AND ($2::text IS NULL OR ${textMatchSql(['s.code', 's.name', 's.phone'], '$2')})
         AND ($3::uuid IS NULL OR s.group_id = $3) AND ($4::text IS NULL OR $4 = 'ALL' OR s.status = $4)
       ORDER BY ${order}`,
      [branchId, q.q?.trim() || null, q.groupId ?? null, q.status ?? 'ACTIVE'],
    )
    let ids = r.rows.map((x) => x.id)
    const first = !cur
    const byDebt = q.withDebt || q.debtFrom || q.debtTo
    const byPurchased = q.purchasedFrom || q.purchasedTo
    const bal = byDebt || first ? await PartnerQuery.supplierBalances(this.pool, ids) : null
    const tot = byPurchased || first ? await this.purchaseTotals(ids) : null
    const inRange = (v: Decimal, from?: string, to?: string) => (!from || v.gte(from)) && (!to || v.lte(to))
    if (byDebt || byPurchased)
      ids = ids.filter((id) => {
        const d = bal?.get(id)?.debt ?? toD(0)
        const p = tot?.get(id)?.purchased ?? toD(0)
        return (
          (!q.withDebt || !d.isZero()) &&
          inRange(d, q.debtFrom, q.debtTo) &&
          inRange(p, q.purchasedFrom, q.purchasedTo)
        )
      })
    const start = cur?.i ?? 0
    const pageIds = ids.slice(start, start + limit)
    const rows = pageIds.length
      ? (await this.pool.query(`${SELECT} WHERE s.id = ANY($1::uuid[])`, [pageIds])).rows
      : []
    const pos = new Map(pageIds.map((id, k) => [id, k]))
    rows.sort((x, y) => pos.get(x.id as string)! - pos.get(y.id as string)!)
    const items = await this.withDebt(rows.map(toDto))
    let sums: Record<string, string> | undefined
    if (first && bal && tot) {
      let debt = toD(0)
      let purchased = toD(0)
      let net = toD(0)
      for (const id of ids) {
        debt = debt.plus(bal.get(id)!.debt)
        purchased = purchased.plus(tot.get(id)!.purchased)
        net = net.plus(tot.get(id)!.net)
      }
      sums = { debt: debt.toString(), totalPurchased: purchased.toString(), totalNet: net.toString() }
    }
    return {
      items,
      nextCursor: start + limit < ids.length ? encodeCursor({ i: start + limit }) : null,
      ...(first ? { total: ids.length, sums } : {}),
    }
  }

  /** Tổng mua (phiếu nhập hoàn thành) và tổng mua trừ trả hàng nhập của nhiều NCC. */
  private async purchaseTotals(ids: string[]): Promise<Map<string, { purchased: Decimal; net: Decimal }>> {
    const out = new Map<string, { purchased: Decimal; net: Decimal }>()
    for (const id of ids) out.set(id, { purchased: toD(0), net: toD(0) })
    if (!ids.length) return out
    const r = await this.pool.query<{ supplier_id: string; purchased: string; returned: string }>(
      `SELECT x.supplier_id, SUM(x.purchased)::text AS purchased, SUM(x.returned)::text AS returned FROM (
         SELECT supplier_id, total_payable AS purchased, 0 AS returned FROM purchase_receipts
           WHERE supplier_id = ANY($1::uuid[]) AND status = 'COMPLETED'
         UNION ALL
         SELECT supplier_id, 0, total_return + refundable_costs FROM purchase_returns
           WHERE supplier_id = ANY($1::uuid[]) AND status = 'COMPLETED'
       ) x GROUP BY x.supplier_id`,
      [ids],
    )
    for (const x of r.rows) {
      const p = toD(x.purchased)
      out.set(x.supplier_id, { purchased: p, net: p.minus(x.returned) })
    }
    return out
  }

  /** H10: gắn tổng mua vào 1 trang NCC. */
  private async withTotals(list: SupplierDto[]): Promise<SupplierDto[]> {
    const tot = await this.purchaseTotals(list.map((s) => s.id))
    for (const s of list) {
      const t = tot.get(s.id)!
      s.totalPurchased = t.purchased.toString()
      s.totalNet = t.net.toString()
    }
    return list
  }

  async get(id: string, db: DbPool | DbClient = this.pool): Promise<SupplierDto> {
    const r = await db.query(`${SELECT} WHERE s.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhà cung cấp')
    return (await this.withDebt([toDto(r.rows[0])]))[0]!
  }

  private async checkPhone(db: DbClient, branchId: string, phone: string | null, exceptId?: string) {
    if (!phone) return
    const r = await db.query(
      `SELECT code, name FROM suppliers WHERE branch_id = $1 AND phone = $2 AND deleted_at IS NULL AND id <> COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000')`,
      [branchId, phone, exceptId ?? null],
    )
    if (r.rows[0])
      throw new DomainError(
        'DUPLICATE_PHONE',
        `SĐT ${phone} đã có ở NCC ${r.rows[0].code} — ${r.rows[0].name} (cùng chi nhánh)`,
      )
  }

  async create(
    tx: DbClient,
    a: AuthContext,
    branchId: string,
    b: SupplierInput,
    o: { bulk?: boolean } = {},
  ): Promise<string> {
    const phone = normPhone(b.phone)
    await this.checkPhone(tx, branchId, phone)
    const id = newId()
    const code = b.code?.trim() || (await this.codes.next(tx, 'NCC'))
    await tx.query(
      `INSERT INTO suppliers(id, code, branch_id, name, phone, email, address, area, ward, organization, tax_code, contact_name, group_id,
         payment_terms_days, note, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16)`,
      [
        id,
        code,
        branchId,
        b.name.trim(),
        phone,
        b.email ?? null,
        b.address ?? null,
        b.area ?? null,
        b.ward ?? null,
        b.organization ?? null,
        b.taxCode ?? null,
        b.contactName ?? null,
        b.groupId ?? null,
        b.paymentTermsDays ?? null,
        b.note ?? null,
        a.userId,
      ],
    )
    if (!o.bulk)
      await this.audit.write(tx, a, {
        module: 'partners',
        action: 'CREATE',
        entityType: 'supplier',
        entityId: id,
        entityCode: code,
        branchId,
        after: b,
      })
    return id
  }

  async update(tx: DbClient, a: AuthContext, id: string, b: SupplierInput): Promise<void> {
    const before = await this.get(id, tx)
    if (before.deleted) throw new DomainError('NOT_FOUND', 'Nhà cung cấp đã bị xóa')
    const phone = b.phone === undefined ? before.phone : normPhone(b.phone)
    await this.checkPhone(tx, before.branchId, phone, id)
    const v = <K extends keyof SupplierInput>(k: K, cur: unknown) => (b[k] === undefined ? cur : b[k])
    await tx.query(
      `UPDATE suppliers SET name = $2, phone = $3, email = $4, address = $5, area = $6, ward = $7, organization = $8, tax_code = $9,
         contact_name = $10, group_id = $11, payment_terms_days = $12, note = $13, updated_by = $14, updated_at = now() WHERE id = $1`,
      [
        id,
        b.name.trim(),
        phone,
        v('email', before.email),
        v('address', before.address),
        v('area', before.area),
        v('ward', before.ward),
        v('organization', before.organization),
        v('taxCode', before.taxCode),
        v('contactName', before.contactName),
        v('groupId', before.groupId),
        v('paymentTermsDays', before.paymentTermsDays),
        v('note', before.note),
        a.userId,
      ],
    )
    await this.audit.write(tx, a, {
      module: 'partners',
      action: 'UPDATE',
      entityType: 'supplier',
      entityId: id,
      entityCode: before.code,
      branchId: before.branchId,
      before,
      after: b,
    })
  }

  async setStatus(tx: DbClient, a: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<void> {
    const s = await this.get(id, tx)
    await tx.query(`UPDATE suppliers SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
      id,
      status,
      a.userId,
    ])
    await this.audit.write(tx, a, {
      module: 'partners',
      action: status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'supplier',
      entityId: id,
      entityCode: s.code,
      branchId: s.branchId,
    })
  }

  /** Xóa = ẩn, giữ giao dịch; tên hiện "{DEL}". SĐT được giải phóng. */
  async remove(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const s = await this.get(id, tx)
    await assertPartnerDeletable(tx, 'SUPPLIER', id, s.code) // CR-044
    await tx.query(
      `UPDATE suppliers SET deleted_at = now(), status = 'INACTIVE', name = name || ' {DEL}', updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'partners',
      action: 'DELETE',
      entityType: 'supplier',
      entityId: id,
      entityCode: s.code,
      branchId: s.branchId,
      before: s,
    })
  }

  /** Xóa nhóm NCC (CR-044): không có → NOT_FOUND; còn NCC → phải xác nhận (NCC thành "không nhóm"); ghi lịch sử thao tác. */
  async removeGroup(
    tx: DbClient,
    a: AuthContext,
    id: string,
    confirmed = false,
  ): Promise<{ suppliers: number }> {
    const g = await tx.query(`SELECT name FROM supplier_groups WHERE id = $1 FOR UPDATE`, [id])
    if (!g.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhóm nhà cung cấp')
    const n = (
      await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM suppliers WHERE group_id = $1 AND deleted_at IS NULL`,
        [id],
      )
    ).rows[0]!.n
    if (n > 0 && !confirmed)
      throw new DomainError(
        'ENTITY_IN_USE',
        `Nhóm "${g.rows[0].name as string}" đang có ${n} nhà cung cấp — xác nhận xóa thì các NCC này thành "không nhóm"`,
        { suppliers: n },
      )
    const moved = await tx.query(`UPDATE suppliers SET group_id = NULL WHERE group_id = $1`, [id])
    await tx.query(`DELETE FROM supplier_groups WHERE id = $1`, [id])
    await this.audit.write(tx, a, {
      module: 'partners',
      action: 'DELETE',
      entityType: 'supplier_group',
      entityId: id,
      entityCode: g.rows[0].name as string,
      after: { suppliersUngrouped: moved.rowCount ?? 0 },
    })
    return { suppliers: moved.rowCount ?? 0 }
  }

  // ───────────── Import / export ─────────────
  static readonly COLUMNS = [
    'Mã NCC',
    'Tên NCC',
    'Điện thoại',
    'Email',
    'Địa chỉ',
    'Khu vực',
    'Phường/Xã',
    'Công ty',
    'Mã số thuế',
    'Người liên hệ',
    'Nhóm NCC',
    'Ghi chú',
  ] as const

  async export(a: AuthContext, branchId: string): Promise<Buffer> {
    const r = await this.pool.query(
      `${SELECT} WHERE s.branch_id = $1 AND s.deleted_at IS NULL ORDER BY s.code`,
      [branchId],
    )
    // CR-061: file xuất theo đúng quyền như danh sách — che SĐT, bỏ số nợ khi không có quyền.
    const list = (await this.withDebt(r.rows.map(toDto))).map((x) => maskPartner(a, 'supplier', x))
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Nhà cung cấp')
    ws.addRow([...SuppliersService.COLUMNS, 'Nợ cần trả', 'Trạng thái'])
    ws.getRow(1).font = { bold: true }
    for (const s of list)
      ws.addRow([
        s.code,
        s.name,
        s.phone ?? '',
        s.email ?? '',
        s.address ?? '',
        s.area ?? '',
        s.ward ?? '',
        s.organization ?? '',
        s.taxCode ?? '',
        s.contactName ?? '',
        s.groupName ?? '',
        s.note ?? '',
        canSeeDebt(a, 'supplier') ? s.debt : '',
        s.status === 'ACTIVE' ? 'Đang hoạt động' : 'Ngừng',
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
        : typeof v === 'object' && 'text' in v
          ? String(v.text)
          : String(v).trim()
    const header = (ws.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(cell)
    const col = (n: string) => header.indexOf(n) + 1
    if (!col('Tên NCC'))
      throw new DomainError('VALIDATION_FAILED', 'Thiếu cột "Tên NCC" — dùng file xuất ra làm mẫu')
    const rows: { row: number; data: SupplierInput; group: string }[] = []
    const errors: { row: number; message: string }[] = []
    ws.eachRow((r, n) => {
      if (n === 1) return
      const g = (name: string) => (col(name) ? cell(r.getCell(col(name)).value) : '')
      if (!g('Tên NCC') && !g('Mã NCC')) return
      if (!g('Tên NCC')) errors.push({ row: n, message: 'Thiếu tên NCC' })
      rows.push({
        row: n,
        group: g('Nhóm NCC'),
        data: {
          code: g('Mã NCC') || undefined,
          name: g('Tên NCC'),
          phone: g('Điện thoại') || null,
          email: g('Email') || null,
          address: g('Địa chỉ') || null,
          area: g('Khu vực') || null,
          ward: g('Phường/Xã') || null,
          organization: g('Công ty') || null,
          taxCode: g('Mã số thuế') || null,
          contactName: g('Người liên hệ') || null,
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
          let groupId: string | null = null
          if (r.group) {
            groupId =
              (await c.query(`SELECT id FROM supplier_groups WHERE lower(name) = lower($1)`, [r.group]))
                .rows[0]?.id ?? null
            if (!groupId) {
              groupId = newId()
              await c.query(
                `INSERT INTO supplier_groups(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`,
                [groupId, r.group, a.userId],
              )
              // CR-058 (P3): nhóm tự tạo khi nhập Excel cũng ghi lịch sử thao tác.
              await this.audit.write(c, a, {
                module: 'partners',
                action: 'CREATE',
                entityType: 'supplier_group',
                entityId: groupId,
                entityCode: r.group,
                after: { name: r.group, source: 'import' },
              })
            }
          }
          const ex = r.data.code
            ? (
                await c.query(
                  `SELECT id, branch_id FROM suppliers WHERE lower(code) = lower($1) AND deleted_at IS NULL`,
                  [r.data.code],
                )
              ).rows[0]
            : undefined
          if (ex) {
            if (ex.branch_id !== branchId)
              throw new DomainError('BRANCH_SCOPE_DENIED', `Mã ${r.data.code} thuộc chi nhánh khác`)
            await this.update(c, a, ex.id, { ...r.data, groupId })
            updated++
          } else {
            await this.create(c, a, branchId, { ...r.data, groupId }, { bulk: true })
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
                  ? 'Trùng mã NCC'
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
        entityType: 'supplier_import',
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
