/** Khuyến mại + voucher (Gói 2 — CR-020): quản lý danh mục. Áp khuyến mại khi bán ở sales (domain-core applyPromotions). */
import { randomInt } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type Promotion, type PromotionKind, toD } from '@kiot/domain-core'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, PermissionService, idList, newId } from '../platform'
import { toPromotion } from './promotion.query'
import { normalizeRules } from './rules'

export interface PromotionInput {
  code?: string | null
  name: string
  kind: PromotionKind
  status?: 'ACTIVE' | 'INACTIVE'
  startAt?: string | null
  endAt?: string | null
  branchIds?: string[] | null
  customerGroupIds?: string[] | null
  rules: unknown
  note?: string | null
}
export interface PromotionDto extends Promotion {
  note: string | null
  updatedAt: string
}
export interface CampaignInput {
  code?: string | null
  name: string
  value: string
  minInvoiceTotal?: string | null
  startAt?: string | null
  endAt?: string | null
  branchIds?: string[] | null
  status?: 'ACTIVE' | 'INACTIVE'
  note?: string | null
}
export interface CampaignDto {
  id: string
  code: string
  name: string
  value: string
  minInvoiceTotal: string
  startAt: string | null
  endAt: string | null
  branchIds: string[] | null
  status: 'ACTIVE' | 'INACTIVE'
  note: string | null
  issued: number
  used: number
}
export interface VoucherDto {
  id: string
  code: string
  status: 'ISSUED' | 'USED' | 'CANCELLED'
  createdAt: string
  usedAt: string | null
  usedInvoiceCode: string | null
}

const iso = (v: unknown) => (v ? (v as Date).toISOString() : null)
const toDate = (v: string | null | undefined, what: string) => {
  if (!v) return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw new DomainError('VALIDATION_FAILED', `${what} không hợp lệ`)
  return d
}
/** Mã voucher: 8 ký tự dễ đọc (bỏ 0/O, 1/I). */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const voucherCode = () => Array.from({ length: 8 }, () => ALPHA[randomInt(ALPHA.length)]).join('')

@Injectable()
export class PromotionsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /** CR-048: chỉ tạo / sửa trong các chi nhánh mình có quyền (toàn chuỗi → cần quyền ở mọi chi nhánh). */
  private scope(a: AuthContext, key: string, ...scopes: (readonly string[] | null | undefined)[]) {
    return this.perms.assertBranchScope(this.pool, a, key, ...scopes.map((s) => (s?.length ? s : null)))
  }

  // ───────────── Khuyến mại ─────────────
  /**
   * Lọc nhiều điều kiện (như KiotViet): trạng thái, hiệu lực (còn / hết hiệu lực tại lúc xem), hình thức (1 hoặc nhiều).
   * Còn hiệu lực = chưa tới ngày kết thúc (kể cả chưa bắt đầu); hết hiệu lực = đã qua ngày kết thúc.
   */
  async list(q: { status?: string; q?: string; validity?: string; kind?: string }): Promise<PromotionDto[]> {
    const r = await this.pool.query(
      `SELECT * FROM promotions WHERE ($1::text IS NULL OR status = $1)
         AND ($2::text IS NULL OR code ILIKE '%' || $2 || '%' OR name ILIKE '%' || $2 || '%')
         AND ($3::text IS NULL OR ($3 = 'valid') = (end_at IS NULL OR end_at >= now()))
         AND ($4::text[] IS NULL OR kind = ANY($4))
       ORDER BY status, start_at DESC NULLS LAST, code`,
      [q.status || null, q.q?.trim() || null, q.validity || null, idList(q.kind)],
    )
    return r.rows.map((x) => ({
      ...toPromotion(x),
      note: (x.note as string) ?? null,
      updatedAt: iso(x.updated_at)!,
    }))
  }

  async get(id: string): Promise<PromotionDto> {
    const r = await this.pool.query(`SELECT * FROM promotions WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy khuyến mại')
    const x = r.rows[0]
    return { ...toPromotion(x), note: (x.note as string) ?? null, updatedAt: iso(x.updated_at)! }
  }

  private async check(tx: DbClient, b: PromotionInput) {
    if (!b.name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên chương trình')
    const start = toDate(b.startAt, 'Ngày bắt đầu')
    const end = toDate(b.endAt, 'Ngày kết thúc')
    if (start && end && start > end)
      throw new DomainError('VALIDATION_FAILED', 'Ngày kết thúc phải sau ngày bắt đầu')
    const n = normalizeRules(b.kind, b.rules)
    if (n.productIds.length) {
      const r = await tx.query<{ id: string }>(
        `SELECT id FROM products WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [n.productIds],
      )
      if (r.rowCount !== n.productIds.length)
        throw new DomainError('VALIDATION_FAILED', 'Có hàng không tồn tại / đã xóa')
    }
    if (n.categoryIds.length) {
      const r = await tx.query(`SELECT id FROM categories WHERE id = ANY($1::uuid[])`, [n.categoryIds])
      if (r.rowCount !== n.categoryIds.length)
        throw new DomainError('VALIDATION_FAILED', 'Có nhóm hàng không tồn tại')
    }
    return { start, end, rules: n.rules }
  }

  private async nextCode(tx: DbClient, table: string, prefix: string) {
    const r = await tx.query<{ n: string }>(
      `SELECT COALESCE(MAX(substring(code FROM '^${prefix}(\\d+)$')::int), 0) + 1 AS n FROM ${table}`,
    )
    return `${prefix}${String(r.rows[0]!.n).padStart(6, '0')}`
  }

  async create(a: AuthContext, b: PromotionInput): Promise<PromotionDto> {
    const id = newId()
    await this.scope(a, 'marketing.promotion.create', b.branchIds)
    await withTx(this.pool, async (tx) => {
      const c = await this.check(tx, b)
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('promotion-code'))`)
      const code = b.code?.trim() || (await this.nextCode(tx, 'promotions', 'KM'))
      const dup = await tx.query(`SELECT 1 FROM promotions WHERE upper(code) = upper($1)`, [code])
      if (dup.rowCount) throw new DomainError('DUPLICATE_VALUE', `Mã ${code} đã có`)
      await tx.query(
        `INSERT INTO promotions(id, code, name, kind, status, start_at, end_at, branch_ids, customer_group_ids, rules, note,
           created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)`,
        [
          id,
          code,
          b.name.trim(),
          b.kind,
          b.status ?? 'ACTIVE',
          c.start,
          c.end,
          b.branchIds?.length ? b.branchIds : null,
          b.customerGroupIds?.length ? b.customerGroupIds : null,
          JSON.stringify(c.rules),
          b.note ?? null,
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'marketing',
        action: 'CREATE',
        entityType: 'promotion',
        entityId: id,
        entityCode: code,
        after: { ...b, rules: c.rules },
      })
    })
    return this.get(id)
  }

  async update(a: AuthContext, id: string, b: PromotionInput): Promise<PromotionDto> {
    const before = await this.get(id)
    if (b.kind !== before.kind)
      throw new DomainError('VALIDATION_FAILED', 'Không đổi được loại khuyến mại — tạo chương trình mới')
    await this.scope(a, 'marketing.promotion.update', before.branchIds, b.branchIds)
    await withTx(this.pool, async (tx) => {
      const c = await this.check(tx, b)
      await tx.query(
        `UPDATE promotions SET name = $2, status = $3, start_at = $4, end_at = $5, branch_ids = $6, customer_group_ids = $7,
           rules = $8, note = $9, updated_by = $10, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.status ?? before.status,
          c.start,
          c.end,
          b.branchIds?.length ? b.branchIds : null,
          b.customerGroupIds?.length ? b.customerGroupIds : null,
          JSON.stringify(c.rules),
          b.note ?? null,
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'marketing',
        action: 'UPDATE',
        entityType: 'promotion',
        entityId: id,
        entityCode: before.code,
        before,
        after: { ...b, rules: c.rules },
      })
    })
    return this.get(id)
  }

  // ───────────── Voucher ─────────────
  async campaigns(): Promise<CampaignDto[]> {
    const r = await this.pool.query(
      `SELECT c.*, c.value::text AS v, c.min_invoice_total::text AS m,
         (SELECT count(*) FROM vouchers v WHERE v.campaign_id = c.id AND v.status <> 'CANCELLED')::int AS issued,
         (SELECT count(*) FROM vouchers v WHERE v.campaign_id = c.id AND v.status = 'USED')::int AS used
       FROM voucher_campaigns c ORDER BY c.created_at DESC`,
    )
    return r.rows.map((x) => this.toCampaign(x))
  }

  private toCampaign(x: Record<string, unknown>): CampaignDto {
    return {
      id: x.id as string,
      code: x.code as string,
      name: x.name as string,
      value: toD(x.v as string).toString(),
      minInvoiceTotal: toD(x.m as string).toString(),
      startAt: iso(x.start_at),
      endAt: iso(x.end_at),
      branchIds: (x.branch_ids as string[]) ?? null,
      status: x.status as CampaignDto['status'],
      note: (x.note as string) ?? null,
      issued: x.issued as number,
      used: x.used as number,
    }
  }

  async campaign(id: string): Promise<CampaignDto> {
    const c = (await this.campaigns()).find((x) => x.id === id)
    if (!c) throw new DomainError('NOT_FOUND', 'Không tìm thấy đợt voucher')
    return c
  }

  async saveCampaign(a: AuthContext, b: CampaignInput, id?: string): Promise<CampaignDto> {
    if (!b.name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên đợt phát hành')
    if (!toD(b.value || '0').gt(0)) throw new DomainError('VALIDATION_FAILED', 'Mệnh giá phải > 0')
    const start = toDate(b.startAt, 'Ngày bắt đầu')
    const end = toDate(b.endAt, 'Ngày kết thúc')
    if (start && end && start > end)
      throw new DomainError('VALIDATION_FAILED', 'Ngày kết thúc phải sau ngày bắt đầu')
    const cid = id ?? newId()
    await this.scope(
      a,
      id ? 'marketing.voucher.update' : 'marketing.voucher.create',
      ...(id ? [(await this.campaign(id)).branchIds] : []),
      b.branchIds,
    )
    await withTx(this.pool, async (tx) => {
      // CR-058 (CV1): sửa đợt voucher ghi cả giá trị cũ (mệnh giá, hạn dùng, chi nhánh).
      const before = id
        ? (
            await tx.query(
              `SELECT name, value::text AS value, min_invoice_total::text AS "minInvoiceTotal", start_at AS "startAt",
                      end_at AS "endAt", branch_ids AS "branchIds", status, note FROM voucher_campaigns WHERE id = $1 FOR UPDATE`,
              [id],
            )
          ).rows[0]
        : undefined
      if (id) {
        const used = await tx.query(
          `SELECT 1 FROM vouchers WHERE campaign_id = $1 AND status = 'USED' LIMIT 1`,
          [id],
        )
        const old = await tx.query<{ v: string }>(
          `SELECT value::text AS v FROM voucher_campaigns WHERE id = $1`,
          [id],
        )
        if (!old.rowCount) throw new DomainError('NOT_FOUND', 'Không tìm thấy đợt voucher')
        if (used.rowCount && !toD(old.rows[0]!.v).eq(b.value))
          throw new DomainError('VALIDATION_FAILED', 'Đợt đã có voucher được dùng — không đổi mệnh giá')
        await tx.query(
          `UPDATE voucher_campaigns SET name = $2, value = $3, min_invoice_total = $4, start_at = $5, end_at = $6, branch_ids = $7,
             status = $8, note = $9, updated_by = $10, updated_at = now() WHERE id = $1`,
          [
            id,
            b.name.trim(),
            b.value,
            b.minInvoiceTotal || '0',
            start,
            end,
            b.branchIds?.length ? b.branchIds : null,
            b.status ?? 'ACTIVE',
            b.note ?? null,
            a.userId,
          ],
        )
      } else {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext('voucher-campaign-code'))`)
        const code = b.code?.trim() || (await this.nextCode(tx, 'voucher_campaigns', 'VC'))
        const dup = await tx.query(`SELECT 1 FROM voucher_campaigns WHERE upper(code) = upper($1)`, [code])
        if (dup.rowCount) throw new DomainError('DUPLICATE_VALUE', `Mã ${code} đã có`)
        await tx.query(
          `INSERT INTO voucher_campaigns(id, code, name, value, min_invoice_total, start_at, end_at, branch_ids, status, note,
             created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`,
          [
            cid,
            code,
            b.name.trim(),
            b.value,
            b.minInvoiceTotal || '0',
            start,
            end,
            b.branchIds?.length ? b.branchIds : null,
            b.status ?? 'ACTIVE',
            b.note ?? null,
            a.userId,
          ],
        )
      }
      await this.audit.write(tx, a, {
        module: 'marketing',
        action: id ? 'UPDATE' : 'CREATE',
        entityType: 'voucher_campaign',
        entityId: cid,
        ...(before ? { before } : {}),
        after: b,
      })
    })
    return this.campaign(cid)
  }

  /** Phát hành `count` mã mới (ngẫu nhiên, không trùng) hoặc theo danh sách mã nhập tay. */
  async issue(
    a: AuthContext,
    campaignId: string,
    b: { count?: number; codes?: string[] },
  ): Promise<VoucherDto[]> {
    const camp = await this.campaign(campaignId)
    await this.scope(a, 'marketing.voucher.issue', camp.branchIds)
    const want = b.codes?.map((c) => c.trim().toUpperCase()).filter(Boolean) ?? []
    const n = want.length || b.count || 0
    if (n < 1 || n > 1000) throw new DomainError('VALIDATION_FAILED', 'Phát hành 1 – 1.000 mã mỗi lần')
    if (want.some((c) => !/^[A-Z0-9-]{4,30}$/.test(c)))
      throw new DomainError('VALIDATION_FAILED', 'Mã voucher 4 – 30 ký tự chữ / số')
    const ids: string[] = []
    await withTx(this.pool, async (tx) => {
      const codes = new Set<string>(want)
      if (codes.size !== want.length) throw new DomainError('DUPLICATE_VALUE', 'Danh sách có mã trùng')
      if (want.length) {
        const dup = await tx.query<{ code: string }>(
          `SELECT code FROM vouchers WHERE code = ANY($1::text[])`,
          [want],
        )
        if (dup.rowCount)
          throw new DomainError('DUPLICATE_VALUE', `Mã đã có: ${dup.rows.map((x) => x.code).join(', ')}`)
      } else {
        while (codes.size < n) {
          const batch = Array.from({ length: n - codes.size }, voucherCode).filter((c) => !codes.has(c))
          const dup = await tx.query<{ code: string }>(
            `SELECT code FROM vouchers WHERE code = ANY($1::text[])`,
            [batch],
          )
          const taken = new Set(dup.rows.map((x) => x.code))
          for (const c of batch) if (!taken.has(c)) codes.add(c)
        }
      }
      for (const code of codes) {
        const id = newId()
        ids.push(id)
        await tx.query(`INSERT INTO vouchers(id, campaign_id, code) VALUES ($1,$2,$3)`, [
          id,
          campaignId,
          code,
        ])
      }
      await this.audit.write(tx, a, {
        module: 'marketing',
        action: 'CREATE',
        entityType: 'voucher',
        entityId: campaignId,
        after: { count: codes.size },
      })
    })
    return (await this.vouchers(campaignId)).filter((v) => ids.includes(v.id))
  }

  async vouchers(campaignId: string, a?: AuthContext): Promise<VoucherDto[]> {
    // CR-058 (V1): mã voucher chưa dùng có giá trị như tiền → chỉ người có quyền Phát hành (hoặc Chủ cửa hàng) thấy đủ mã;
    // đợt không áp cho chi nhánh đang làm thì không xem được.
    const full = !a || a.isOwner || a.permissions.has('marketing.voucher.issue')
    if (a && !a.isOwner) {
      const c = await this.pool.query<{ branch_ids: string[] | null }>(
        `SELECT branch_ids FROM voucher_campaigns WHERE id = $1`,
        [campaignId],
      )
      const ids = c.rows[0]?.branch_ids
      if (ids?.length && !ids.includes(a.branchId!))
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Đợt voucher không áp dụng cho chi nhánh này')
    }
    const r = await this.pool.query(
      `SELECT v.id, v.code, v.status, v.created_at, v.used_at, i.code AS invoice_code
       FROM vouchers v LEFT JOIN invoices i ON i.id = v.used_invoice_id WHERE v.campaign_id = $1 ORDER BY v.created_at, v.code`,
      [campaignId],
    )
    return r.rows.map((x) => ({
      id: x.id as string,
      code: full || x.status !== 'ISSUED' ? (x.code as string) : `${(x.code as string).slice(0, 2)}******`,
      status: x.status as VoucherDto['status'],
      createdAt: iso(x.created_at)!,
      usedAt: iso(x.used_at),
      usedInvoiceCode: (x.invoice_code as string) ?? null,
    }))
  }

  async cancelVoucher(a: AuthContext, id: string) {
    const c = (
      await this.pool.query<{ branch_ids: string[] | null }>(
        `SELECT c.branch_ids FROM vouchers v JOIN voucher_campaigns c ON c.id = v.campaign_id WHERE v.id = $1`,
        [id],
      )
    ).rows[0]
    if (!c) throw new DomainError('NOT_FOUND', 'Không tìm thấy voucher')
    await this.scope(a, 'marketing.voucher.delete', c.branch_ids)
    const r = await this.pool.query(
      `UPDATE vouchers SET status = 'CANCELLED' WHERE id = $1 AND status = 'ISSUED' RETURNING code, campaign_id`,
      [id],
    )
    if (!r.rowCount) throw new DomainError('VALIDATION_FAILED', 'Chỉ hủy được voucher chưa dùng')
    await this.audit.write(this.pool, a, {
      module: 'marketing',
      action: 'CANCEL',
      entityType: 'voucher',
      entityId: id,
      entityCode: r.rows[0].code as string,
    })
  }
}
