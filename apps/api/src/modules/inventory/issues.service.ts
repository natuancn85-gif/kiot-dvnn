/**
 * Xuất hủy XH (03 B4b) và xuất dùng nội bộ XD (03 B4c), S14: phiếu tạm → hoàn thành (ghi sổ qua bộ ghi sổ, giá trị = giá vốn
 * hiện tại), hủy (đảo tại lúc hủy — QĐ-11 = B), sao chép, sửa thông tin chung; ô chứng từ liên quan (vd. phiếu chuyển bị lệch).
 * Danh mục lý do hủy / loại xuất.
 */
import { randomUUID } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, type PermissionKey } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { type PostResult, type PostingEngine, chuanSerial } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { CatalogQuery, serialsForLines, productMatchSql } from '../catalog'
import {
  AuditService,
  type AuthContext,
  checkDraftVersion,
  draftUpdatedAt,
  NotificationService,
  POSTING_ENGINE,
  PlatformCodes,
  SettingsService,
  idList,
  textMatchSql,
  assertOwnBackDoc,
  ownDocSql,
} from '../platform'
import { detId, meta, need, prior, relatedDocView, requireWarehouse, resolveRelatedDoc, s } from './common'
import { ISSUE_TABLES, type IssueDoc, type IssueKind, issueHandler, writeIssue } from './issue.handler'

export interface IssueLineInput {
  productId: string
  qty: string
  note?: string | null
  /** CR-035: Serial/IMEI xuất (chi nhánh bật quản lý serial). */
  serials?: string[] | null
}
export interface IssueInput {
  warehouseId: string
  /** XH: lý do hủy · XD: loại xuất (bắt buộc). */
  categoryId: string
  handledBy?: string | null
  receiverUserId?: string | null
  /** Mã chứng từ liên quan (vd. CH000012). */
  relatedDocCode?: string | null
  note?: string | null
  lines: IssueLineInput[]
}

const PERM: Record<
  IssueKind,
  {
    view: PermissionKey
    create: PermissionKey
    update: PermissionKey
    cancel: PermissionKey
    approve: PermissionKey
  }
> = {
  XH: {
    view: 'inventory.disposal.view',
    create: 'inventory.disposal.create',
    update: 'inventory.disposal.update',
    cancel: 'inventory.disposal.cancel',
    approve: 'inventory.disposal.approve',
  },
  XD: {
    view: 'inventory.internal_issue.view',
    create: 'inventory.internal_issue.create',
    update: 'inventory.internal_issue.update',
    cancel: 'inventory.internal_issue.cancel',
    approve: 'inventory.internal_issue.approve',
  },
}
const CATEGORY = {
  XH: { table: 'disposal_reasons', label: 'Lý do hủy' },
  XD: { table: 'internal_issue_types', label: 'Loại xuất' },
} as const

type Row = Record<string, unknown> & { id: string; code: string; status: string; branch_id: string }

@Injectable()
export class IssuesService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly codes: PlatformCodes,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
  ) {}

  onModuleInit(): void {
    this.engine.register(issueHandler('XH'))
    this.engine.register(issueHandler('XD'))
  }

  private async row(k: IssueKind, id: string, db: DbPool | DbClient = this.pool, lock = false): Promise<Row> {
    const t = ISSUE_TABLES[k]
    const r = await db.query(`SELECT * FROM ${t.header} WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
    const x = r.rows[0] as Row | undefined
    if (!x) throw new DomainError('NOT_FOUND', `Không tìm thấy ${t.label.toLowerCase()}`)
    return x
  }
  private own(a: AuthContext, x: Record<string, unknown> & { branch_id: string }) {
    if (x.branch_id !== a.branchId) throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    // CR-059: phiếu của mình = mình lập / mình xuất / mình nhận.
    assertOwnBackDoc(
      a,
      [x.created_by, x.disposed_by, x.issued_by, x.receiver_user_id] as (string | null)[],
      'phiếu xuất',
    )
  }
  private async result(k: IssueKind, id: string): Promise<PostResult> {
    const x = await this.row(k, id)
    return {
      docId: id,
      code: x.code,
      status: x.status,
      version: 1,
      txnTime: (x.txn_time as Date).toISOString(),
      warnings: [],
    }
  }

  private async requireUser(db: DbPool | DbClient, id: string | null | undefined, label: string) {
    if (!id) return null
    const r = await db.query(`SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL`, [id])
    if (!r.rowCount) throw new DomainError('VALIDATION_FAILED', `${label} không tồn tại`)
    return id
  }

  /** Kiểm + dựng phiếu (phiếu tạm và ghi sổ dùng chung). */
  private async buildDoc(
    k: IssueKind,
    a: AuthContext,
    b: IssueInput,
    o: {
      id: string
      clientUuid: string
      lineKey: string
      presetCode?: string
      createdBy?: string
      /** Phiếu tạm: giữ serial đã nhập, chưa kiểm đủ số. */
      draft?: boolean
    },
  ): Promise<IssueDoc> {
    await requireWarehouse(this.pool, a, b.warehouseId)
    const cat = await this.pool.query(`SELECT 1 FROM ${CATEGORY[k].table} WHERE id = $1`, [b.categoryId])
    if (!cat.rowCount) throw new DomainError('VALIDATION_FAILED', `${CATEGORY[k].label} không tồn tại`)
    if (!b.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu cần ít nhất 1 dòng hàng')
    const related = await resolveRelatedDoc(this.pool, a.branchId!, b.relatedDocCode)
    const products = await CatalogQuery.getProductsForDocument(
      this.pool,
      b.lines.map((l) => l.productId),
      a.branchId!,
    )
    // CR-035: serial theo dòng — phiếu tạm chỉ chuẩn hóa; hoàn thành thì kiểm đủ số (chi nhánh bật).
    const serials = o.draft
      ? b.lines.map((l) => (l.serials?.length ? chuanSerial(l.serials) : null))
      : serialsForLines(
          (await this.settings.get<boolean>('serial_tracking_enabled', a.branchId!)) === true,
          b.lines.map((l) => {
            const p = products.get(l.productId)!
            return {
              product: p,
              baseQty: toD(l.qty || '0').times(p.conversionValue),
              serials: l.serials ?? null,
            }
          }),
        )
    const lines = b.lines.map((l, i) => {
      const p = products.get(l.productId)!
      if (p.deleted) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: hàng ${p.code} đã bị xóa`)
      if (p.type !== 'GOODS')
        throw new DomainError(
          'VALIDATION_FAILED',
          `Dòng ${i + 1}: ${p.code} không phải hàng hóa (không quản lý tồn)`,
        )
      if (!toD(l.qty).gt(0))
        throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải lớn hơn 0`)
      return {
        lineId: detId(o.lineKey, i),
        productId: p.id,
        baseProductId: p.baseProductId,
        conversionValue: p.conversionValue.toString(),
        qty: toD(l.qty).toString(),
        baseQty: toD(l.qty).times(p.conversionValue).toDecimalPlaces(4).toString(),
        note: l.note ?? null,
        ...(serials[i] ? { serials: serials[i] } : {}),
      }
    })
    return {
      kind: k,
      id: o.id,
      branchId: a.branchId!,
      warehouseId: b.warehouseId,
      categoryId: b.categoryId,
      handledBy: (await this.requireUser(this.pool, b.handledBy, 'Người xuất')) ?? a.userId,
      receiverUserId: k === 'XD' ? await this.requireUser(this.pool, b.receiverUserId, 'Người nhận') : null,
      relatedDocType: related?.type ?? null,
      relatedDocId: related?.id ?? null,
      note: b.note ?? null,
      lines,
      clientUuid: o.clientUuid,
      createdBy: o.createdBy ?? a.userId,
      source: 'web',
      ...(o.presetCode ? { presetCode: o.presetCode } : {}),
    }
  }

  /** Dữ liệu nhập của phiếu đã lưu (hoàn thành phiếu tạm / sao chép). */
  private async inputOf(k: IssueKind, x: Row): Promise<IssueInput> {
    const t = ISSUE_TABLES[k]
    const lines = await this.pool.query(
      `SELECT product_id, qty::text, note, serials FROM ${t.lines} WHERE ${t.fk} = $1 ORDER BY line_no`,
      [x.id],
    )
    const rel = await relatedDocView(this.pool, x.related_doc_type as string, x.related_doc_id as string)
    return {
      warehouseId: x.warehouse_id as string,
      categoryId: x[t.categoryCol] as string,
      handledBy: (x[t.handledByCol] as string) ?? null,
      receiverUserId: k === 'XD' ? ((x.receiver_user_id as string) ?? null) : null,
      relatedDocCode: rel?.code || null,
      note: (x.note as string) ?? null,
      lines: lines.rows.map((l) => ({
        productId: l.product_id,
        qty: s(l.qty)!,
        note: l.note,
        ...(l.serials?.length ? { serials: l.serials as string[] } : {}),
      })),
    }
  }

  // ───────────── Lệnh ─────────────

  async create(a: AuthContext, k: IssueKind, key: string, action: 'draft' | 'complete', b: IssueInput) {
    need(a, PERM[k].create)
    if (action === 'complete') {
      const done = await prior(this.pool, key, k)
      if (done) return done
      this.needApprove(a, k)
      const doc = await this.buildDoc(k, a, b, { id: key, clientUuid: key, lineKey: key })
      return this.alert(a, k, doc, await this.engine.post(issueHandler(k), doc, meta(a, key)))
    }
    const old = await this.pool.query(`SELECT id FROM ${ISSUE_TABLES[k].header} WHERE client_uuid = $1`, [
      key,
    ])
    if (old.rows[0]) return this.result(k, old.rows[0].id as string)
    const doc = await this.buildDoc(k, a, b, { id: key, clientUuid: key, lineKey: key, draft: true })
    await withTx(this.pool, async (tx) => {
      const code = await this.codes.next(tx, k)
      await writeIssue(tx, doc, { id: key, code, status: 'DRAFT', txnTime: new Date(), posted: false })
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'CREATE',
        entityType: ISSUE_TABLES[k].header,
        entityId: key,
        entityCode: code,
        branchId: a.branchId,
      })
    })
    return this.result(k, key)
  }

  /** Sửa phiếu tạm. If-Match (updatedAt lúc mở) khác bản đang lưu → VERSION_CONFLICT (S21). */
  async updateDraft(
    a: AuthContext,
    k: IssueKind,
    id: string,
    b: IssueInput,
    expectedUpdatedAt?: string | null,
  ) {
    need(a, PERM[k].create)
    const x = await this.row(k, id)
    this.own(a, x)
    if (x.status !== 'DRAFT') throw new DomainError('DOC_STATUS_INVALID', 'Chỉ sửa được phiếu tạm')
    const doc = await this.buildDoc(k, a, b, {
      id,
      clientUuid: x.client_uuid as string,
      lineKey: `${id}:${Date.now()}`,
      createdBy: x.created_by as string,
      draft: true,
    })
    const updatedAt = await withTx(this.pool, async (tx) => {
      const cur = await this.row(k, id, tx, true)
      if (cur.status !== 'DRAFT') throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
      await checkDraftVersion(tx, ISSUE_TABLES[k].header, id, expectedUpdatedAt)
      await writeIssue(tx, doc, { id, code: x.code, status: 'DRAFT', txnTime: new Date(), posted: false })
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: ISSUE_TABLES[k].header,
        entityId: id,
        entityCode: x.code,
        branchId: a.branchId,
      })
      return draftUpdatedAt(tx, ISSUE_TABLES[k].header, id)
    })
    return { ...(await this.result(k, id)), updatedAt }
  }

  /** Hoàn thành phiếu tạm: giữ id + mã đã cấp. */
  async complete(a: AuthContext, k: IssueKind, key: string, id: string) {
    need(a, PERM[k].view)
    this.needApprove(a, k)
    const done = await prior(this.pool, key, k)
    if (done) return done
    const x = await this.row(k, id)
    this.own(a, x)
    if (x.status !== 'DRAFT') throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
    const input = await this.inputOf(k, x)
    const doc = await this.buildDoc(k, a, input, {
      id,
      clientUuid: x.client_uuid as string,
      lineKey: key,
      presetCode: x.code,
      createdBy: x.created_by as string,
    })
    return this.alert(a, k, doc, await this.engine.post(issueHandler(k), doc, meta(a, key)))
  }

  /** CR-054 (chủ dự án 05/12/2026): xuất hủy / xuất dùng nội bộ làm mất hàng khỏi sổ → chỉ người được duyệt mới hoàn thành. */
  private needApprove(a: AuthContext, k: IssueKind): void {
    if (!a.isOwner && !a.permissions.has(PERM[k].approve))
      throw new DomainError(
        'PERMISSION_DENIED',
        `Phiếu ${k === 'XH' ? 'xuất hủy' : 'xuất dùng nội bộ'} cần người có quyền "Duyệt (hoàn thành) phiếu" — lưu phiếu tạm rồi báo người duyệt`,
      )
  }

  /** Người khác Chủ cửa hàng hoàn thành → báo Chủ cửa hàng + người duyệt + người lập (hết khi Chủ cửa hàng xem). */
  private async alert(a: AuthContext, k: IssueKind, doc: IssueDoc, r: PostResult): Promise<PostResult> {
    if (!a.isOwner)
      await this.notify
        .ownerAlert(this.pool, {
          kind: k === 'XH' ? 'DISPOSAL' : 'INTERNAL_ISSUE',
          branchId: doc.branchId,
          actorId: a.userId,
          docType: k,
          docId: r.docId,
          code: r.code,
          summary: `${doc.lines.length} mặt hàng, tổng số lượng ${doc.lines
            .reduce((t, l) => t.plus(l.qty), toD(0))
            .toString()}`,
          alsoUserIds: [doc.createdBy],
        })
        .catch(() => undefined)
    return r
  }

  /** Hủy: phiếu tạm → đổi trạng thái; đã hoàn thành → ghi đảo tại lúc hủy (hàng nhập lại theo đúng giá trị đã xuất). */
  async cancel(a: AuthContext, k: IssueKind, key: string, id: string, reason: string) {
    need(a, PERM[k].cancel)
    const t = ISSUE_TABLES[k]
    const x = await this.row(k, id)
    this.own(a, x)
    if (x.status === 'DRAFT') {
      await withTx(this.pool, async (tx) => {
        await tx.query(
          `UPDATE ${t.header} SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3,
             updated_at = now() WHERE id = $1 AND status = 'DRAFT'`,
          [id, a.userId, reason],
        )
        await this.audit.write(tx, a, {
          module: 'inventory',
          action: 'CANCEL',
          entityType: t.header,
          entityId: id,
          entityCode: x.code,
          branchId: a.branchId,
          after: { reason },
        })
      })
      return this.result(k, id)
    }
    const r = await this.engine.cancel(k, id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers: false,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
    await this.pool.query(`UPDATE ${t.header} SET cancelled_by = $2 WHERE id = $1 AND cancelled_by IS NULL`, [
      id,
      a.userId,
    ])
    return r
  }

  async copy(a: AuthContext, k: IssueKind, key: string, id: string) {
    const x = await this.row(k, id)
    this.own(a, x)
    return this.create(a, k, key, 'draft', await this.inputOf(k, x))
  }

  /** Sửa thông tin chung (không ghi sổ): XH — người xuất, ghi chú; XD — thêm loại xuất, người nhận. */
  async updateInfo(
    a: AuthContext,
    k: IssueKind,
    id: string,
    b: {
      note?: string | null
      handledBy?: string | null
      receiverUserId?: string | null
      categoryId?: string | null
    },
  ) {
    need(a, PERM[k].update)
    const t = ISSUE_TABLES[k]
    await withTx(this.pool, async (tx) => {
      const x = await this.row(k, id, tx, true)
      this.own(a, x)
      if (x.status === 'CANCELLED') throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đã hủy')
      if (b.categoryId !== undefined && b.categoryId !== null && k === 'XH' && x.status !== 'DRAFT')
        throw new DomainError('VALIDATION_FAILED', 'Phiếu xuất hủy đã hoàn thành không đổi lý do hủy')
      if (b.categoryId) {
        const c = await tx.query(`SELECT 1 FROM ${CATEGORY[k].table} WHERE id = $1`, [b.categoryId])
        if (!c.rowCount) throw new DomainError('VALIDATION_FAILED', `${CATEGORY[k].label} không tồn tại`)
      }
      const handledBy =
        b.handledBy !== undefined ? await this.requireUser(tx, b.handledBy, 'Người xuất') : undefined
      const receiver =
        k === 'XD' && b.receiverUserId !== undefined
          ? await this.requireUser(tx, b.receiverUserId, 'Người nhận')
          : undefined
      await tx.query(
        `UPDATE ${t.header} SET note = CASE WHEN $2 THEN $3 ELSE note END,
           ${t.handledByCol} = CASE WHEN $4 THEN $5::uuid ELSE ${t.handledByCol} END,
           ${t.categoryCol} = COALESCE($6::uuid, ${t.categoryCol})
           ${k === 'XD' ? ', receiver_user_id = CASE WHEN $7 THEN $8::uuid ELSE receiver_user_id END' : ''},
           updated_at = now() WHERE id = $1`,
        [
          id,
          b.note !== undefined,
          b.note ?? null,
          handledBy !== undefined,
          handledBy ?? null,
          b.categoryId ?? null,
          ...(k === 'XD' ? [receiver !== undefined, receiver ?? null] : []),
        ],
      )
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: t.header,
        entityId: id,
        entityCode: x.code,
        branchId: a.branchId,
        // CR-058 (I1): ghi cả giá trị cũ — đổi người chịu trách nhiệm sau khi hoàn thành phải lần lại được.
        before: {
          note: x.note ?? null,
          handledBy: x[t.handledByCol] ?? null,
          categoryId: x[t.categoryCol] ?? null,
          ...(k === 'XD' ? { receiverUserId: x.receiver_user_id ?? null } : {}),
        },
        after: b,
      })
    })
    return this.get(a, k, id)
  }

  // ───────────── Đọc ─────────────

  async list(
    a: AuthContext,
    k: IssueKind,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      categoryId?: string
      /** H11 (KV-059): lọc người tạo, người xuất. */
      createdBy?: string
      handledBy?: string
      /** Xuất dùng nội bộ: người nhận (1 hoặc nhiều) — như KiotViet. */
      receiverUserId?: string
      cursor?: string
      limit?: number
    },
  ) {
    need(a, PERM[k].view)
    const t = ISSUE_TABLES[k]
    const limit = Math.min(q.limit ?? 50, 200)
    const r = await this.pool.query(
      `SELECT d.id, d.code, d.status, d.txn_time, d.warehouse_id, w.name AS warehouse_name, d.${t.categoryCol} AS category_id,
         c.name AS category_name, d.total_value::text, d.note, d.related_doc_type, d.related_doc_id,
         h.display_name AS handled_by_name, uc.display_name AS created_by_name,
         (SELECT COALESCE(sum(l.qty), 0)::text FROM ${t.lines} l WHERE l.${t.fk} = d.id) AS total_qty
       FROM ${t.header} d JOIN warehouses w ON w.id = d.warehouse_id JOIN ${CATEGORY[k].table} c ON c.id = d.${t.categoryCol}
       LEFT JOIN users h ON h.id = d.${t.handledByCol} LEFT JOIN users uc ON uc.id = d.created_by
       WHERE d.branch_id = $1
         AND ($2::date IS NULL OR (d.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $2)
         AND ($3::date IS NULL OR (d.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $3)
         AND ($4::text IS NULL OR d.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['d.code', 'd.note'], '$5')}
              OR EXISTS (SELECT 1 FROM ${t.lines} l JOIN products p ON p.id = l.product_id
                         WHERE l.${t.fk} = d.id AND ${productMatchSql('p', '$5')}))
         AND ($6::uuid[] IS NULL OR d.${t.categoryCol} = ANY($6))
         AND ($7::text IS NULL OR (d.txn_time, d.id) < (split_part($7, '|', 1)::timestamptz, split_part($7, '|', 2)::uuid))
         AND ($9::uuid[] IS NULL OR d.created_by = ANY($9))${ownDocSql(a, ['d.created_by', `d.${t.handledByCol}`])}
         AND ($10::uuid[] IS NULL OR d.${t.handledByCol} = ANY($10))
         ${k === 'XD' ? 'AND ($11::uuid[] IS NULL OR d.receiver_user_id = ANY($11))' : 'AND ($11::uuid[] IS NULL OR TRUE)'}
       ORDER BY d.txn_time DESC, d.id DESC LIMIT $8`,
      [
        a.branchId,
        q.from ?? null,
        q.to ?? null,
        q.status || null,
        q.q || null,
        idList(q.categoryId),
        q.cursor ?? null,
        limit + 1,
        idList(q.createdBy),
        idList(q.handledBy),
        k === 'XD' ? idList(q.receiverUserId) : null,
      ],
    )
    const showCost = a.permissions.has('cost.view')
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    return {
      items: await Promise.all(
        rows.map(async (x) => ({
          id: x.id as string,
          code: x.code as string,
          status: x.status as string,
          txnTime: (x.txn_time as Date).toISOString(),
          warehouseId: x.warehouse_id as string,
          warehouseName: x.warehouse_name as string,
          categoryId: x.category_id as string,
          categoryName: x.category_name as string,
          totalQty: s(x.total_qty)!,
          ...(showCost ? { totalValue: s(x.total_value)! } : {}),
          handledByName: (x.handled_by_name as string) ?? null,
          createdByName: (x.created_by_name as string) ?? null,
          relatedDoc: await relatedDocView(
            this.pool,
            x.related_doc_type as string,
            x.related_doc_id as string,
          ),
          note: (x.note as string) ?? null,
        })),
      ),
      nextCursor:
        r.rows.length > limit && last
          ? `${(last.txn_time as Date).toISOString()}|${last.id as string}`
          : null,
    }
  }

  async get(a: AuthContext, k: IssueKind, id: string) {
    need(a, PERM[k].view)
    const t = ISSUE_TABLES[k]
    const x = await this.row(k, id)
    this.own(a, x)
    const showCost = a.permissions.has('cost.view')
    const lines = await this.pool.query(
      `SELECT l.*, l.qty::text AS q, l.unit_cost::text AS uc, l.value::text AS v, p.code, p.full_name, p.unit_name,
         p.is_serial_tracked
       FROM ${t.lines} l JOIN products p ON p.id = l.product_id WHERE l.${t.fk} = $1 ORDER BY l.line_no`,
      [id],
    )
    const names = await this.pool.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM users WHERE id = ANY($1::uuid[])`,
      [[x[t.handledByCol], x.receiver_user_id, x.created_by].filter(Boolean)],
    )
    const name = (uid: unknown) => names.rows.find((u) => u.id === uid)?.display_name ?? null
    const w = (await this.pool.query(`SELECT name FROM warehouses WHERE id = $1`, [x.warehouse_id])).rows[0]
    const c = (
      await this.pool.query(`SELECT name FROM ${CATEGORY[k].table} WHERE id = $1`, [x[t.categoryCol]])
    ).rows[0]
    return {
      id,
      kind: k,
      code: x.code,
      status: x.status,
      txnTime: (x.txn_time as Date).toISOString(),
      updatedAt: (x.updated_at as Date).toISOString(),
      warehouseId: x.warehouse_id as string,
      warehouseName: (w?.name as string) ?? '',
      categoryId: x[t.categoryCol] as string,
      categoryName: (c?.name as string) ?? '',
      handledBy: (x[t.handledByCol] as string) ?? null,
      handledByName: name(x[t.handledByCol]),
      receiverUserId: k === 'XD' ? ((x.receiver_user_id as string) ?? null) : null,
      receiverName: k === 'XD' ? name(x.receiver_user_id) : null,
      createdByName: name(x.created_by),
      relatedDoc: await relatedDocView(this.pool, x.related_doc_type as string, x.related_doc_id as string),
      note: (x.note as string) ?? null,
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: (x.cancel_reason as string) ?? null,
      ...(showCost ? { totalValue: s(x.total_value)! } : {}),
      lines: lines.rows.map((l) => ({
        id: l.id as string,
        lineNo: l.line_no as number,
        productId: l.product_id as string,
        productCode: l.code as string,
        productName: l.full_name as string,
        unitName: l.unit_name as string,
        qty: s(l.q)!,
        note: (l.note as string) ?? null,
        isSerialTracked: l.is_serial_tracked === true,
        serials: (l.serials as string[] | null) ?? null,
        ...(showCost ? { unitCost: s(l.uc)!, value: s(l.v)! } : {}),
      })),
    }
  }

  /** Người dùng của chi nhánh (chọn người xuất / người nhận). */
  async branchUsers(a: AuthContext) {
    const r = await this.pool.query<{ id: string; display_name: string; username: string }>(
      `SELECT u.id, u.display_name, u.username FROM users u
       WHERE u.deleted_at IS NULL AND u.status = 'ACTIVE'
         AND (u.is_owner OR EXISTS (SELECT 1 FROM user_branch_roles r WHERE r.user_id = u.id AND r.branch_id = $1))
       ORDER BY u.display_name`,
      [a.branchId],
    )
    return { items: r.rows.map((u) => ({ id: u.id, displayName: u.display_name, username: u.username })) }
  }

  // ───────────── Danh mục ─────────────

  async categories(a: AuthContext, k: IssueKind) {
    need(a, PERM[k].view)
    const r = await this.pool.query(
      `SELECT id, name${k === 'XH' ? ', system_code' : ', NULL AS system_code'} FROM ${CATEGORY[k].table} ORDER BY name`,
    )
    return {
      items: r.rows.map((x) => ({
        id: x.id as string,
        name: x.name as string,
        systemCode: (x.system_code as string) ?? null,
      })),
    }
  }

  async saveCategory(a: AuthContext, k: IssueKind, id: string | null, name: string) {
    need(a, PERM[k].update)
    const n = name.trim()
    if (!n) throw new DomainError('VALIDATION_FAILED', `Nhập tên ${CATEGORY[k].label.toLowerCase()}`)
    const table = CATEGORY[k].table
    return withTx(this.pool, async (tx) => {
      const dup = await tx.query(
        `SELECT 1 FROM ${table} WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2`,
        [n, id],
      )
      if (dup.rowCount) throw new DomainError('DUPLICATE_VALUE', `${CATEGORY[k].label} "${n}" đã có`)
      let rid = id
      if (id) {
        const r = await tx.query(
          `UPDATE ${table} SET name = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
          [id, n, a.userId],
        )
        if (!r.rowCount)
          throw new DomainError('NOT_FOUND', `Không tìm thấy ${CATEGORY[k].label.toLowerCase()}`)
      } else {
        rid = randomUUID()
        await tx.query(`INSERT INTO ${table}(id, name, created_by) VALUES ($1, $2, $3)`, [rid, n, a.userId])
      }
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: id ? 'UPDATE' : 'CREATE',
        entityType: table,
        entityId: rid,
        after: { name: n },
      })
      return { id: rid!, name: n }
    })
  }
}
