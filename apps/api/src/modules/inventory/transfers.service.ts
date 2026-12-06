/**
 * Chuyển hàng CH (S15, 03 B5, QĐ-04): phiếu tạm → Gửi (Đang chuyển) → Nhận (đúng SL trên phiếu, không sửa SL / giá);
 * Báo lệch (ghi chú bắt buộc, ảnh) — phiếu vẫn Đang chuyển + cờ, thông báo bên chuyển và quản lý; gỡ / đóng báo lệch;
 * hủy khi Đang chuyển (đảo tại lúc hủy, báo lệch tự đóng); phiếu mới ghi "chứng từ liên quan" = phiếu cũ → báo lệch cũ ghi
 * cách xử lý + mã phiếu mới. Quy trình xử lý lệch để linh hoạt (câu hỏi mở #7 chưa trả lời): hủy + lập phiếu đúng,
 * hoặc nhận + xuất hủy phần mất (lý do "Thiếu khi chuyển hàng", chứng từ liên quan = mã phiếu chuyển).
 */
import { randomUUID } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { type PostResult, type PostingEngine, chuanSerial } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { CatalogQuery, serialsForLines, productMatchSql } from '../catalog'
import {
  AuditService,
  type AuthContext,
  NotificationService,
  POSTING_ENGINE,
  PlatformCodes,
  SettingsService,
  checkDraftVersion,
  draftUpdatedAt,
  idList,
  textMatchSql,
  assertOwnBackDoc,
  ownDocSql,
} from '../platform'
import { detId, need, prior, relatedDocView, requireWarehouse, resolveRelatedDoc, s } from './common'
import {
  type TransferDoc,
  transferReceiveHandler,
  transferSendHandler,
  writeTransfer,
} from './transfer.handler'

export interface TransferInput {
  fromWarehouseId: string
  toWarehouseId: string
  relatedDocCode?: string | null
  note?: string | null
  lines: { productId: string; qty: string; note?: string | null; serials?: string[] | null }[]
}

type Row = Record<string, unknown> & {
  id: string
  code: string
  status: string
  branch_id: string
  to_branch_id: string
  to_warehouse_id: string
  from_warehouse_id: string
  has_discrepancy: boolean
}

/** Phiếu Đang chuyển quá N ngày → cảnh báo (03 B5, mặc định 3). */
const OVERDUE_DAYS = 3

@Injectable()
export class TransfersService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly codes: PlatformCodes,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.engine.register(transferSendHandler)
    this.engine.register(transferReceiveHandler)
  }

  private async row(id: string, db: DbPool | DbClient = this.pool, lock = false): Promise<Row> {
    const r = await db.query(`SELECT * FROM transfers WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
    const x = r.rows[0] as Row | undefined
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu chuyển hàng')
    return x
  }
  /** Bên chuyển (chi nhánh của phiếu). */
  private sender(a: AuthContext, x: Row) {
    if (x.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Chỉ chi nhánh chuyển được thao tác việc này')
    // CR-059: bên chuyển — không có quyền xem giao dịch của nhân viên khác thì chỉ thao tác phiếu mình lập / mình chuyển.
    // Bên nhận không xét: hàng đang tới chi nhánh thì ai có quyền nhận cũng nhận được.
    assertOwnBackDoc(a, [x.created_by as string, x.sent_by as string], 'phiếu chuyển hàng')
  }
  /** Bên nhận. */
  private receiver(a: AuthContext, x: Row) {
    if (x.to_branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Chỉ chi nhánh nhận được thao tác việc này')
  }
  private party(a: AuthContext, x: Row) {
    if (x.branch_id !== a.branchId && x.to_branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu chuyển không liên quan chi nhánh này')
  }
  private async result(id: string): Promise<PostResult> {
    const x = await this.row(id)
    return {
      docId: id,
      code: x.code,
      status: x.status,
      version: 1,
      txnTime: (x.txn_time as Date).toISOString(),
      warnings: [],
    }
  }

  private async buildDoc(
    a: AuthContext,
    b: TransferInput,
    o: {
      id: string
      clientUuid: string
      lineKey: string
      code?: string
      createdBy?: string
      draft?: boolean
    },
  ): Promise<TransferDoc> {
    await requireWarehouse(this.pool, a, b.fromWarehouseId)
    const to = (
      await this.pool.query<{ branch_id: string; status: string; bstatus: string }>(
        `SELECT w.branch_id, w.status, b.status AS bstatus FROM warehouses w JOIN branches b ON b.id = w.branch_id
         WHERE w.id = $1`,
        [b.toWarehouseId],
      )
    ).rows[0]
    if (!to) throw new DomainError('NOT_FOUND', 'Không tìm thấy kho nhận')
    if (to.status !== 'ACTIVE' || to.bstatus !== 'ACTIVE')
      throw new DomainError('VALIDATION_FAILED', 'Kho / chi nhánh nhận đã ngừng hoạt động')
    if (b.toWarehouseId === b.fromWarehouseId)
      throw new DomainError('VALIDATION_FAILED', 'Kho nhận phải khác kho chuyển')
    if (!b.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu chuyển cần ít nhất 1 dòng hàng')
    const related = await resolveRelatedDoc(this.pool, a.branchId!, b.relatedDocCode)
    const products = await CatalogQuery.getProductsForDocument(
      this.pool,
      b.lines.map((l) => l.productId),
      a.branchId!,
    )
    // CR-035: serial gửi đi — phiếu tạm giữ nguyên chữ đã gõ, gửi thì kiểm theo thiết lập chi nhánh chuyển.
    const serials = o.draft
      ? b.lines.map((l) => (l.serials?.length ? chuanSerial(l.serials) : null))
      : serialsForLines(
          await this.settings.get<boolean>('serial_tracking_enabled', a.branchId!),
          b.lines.map((l) => {
            const p = products.get(l.productId)!
            return { product: p, baseQty: toD(l.qty).times(p.conversionValue), serials: l.serials ?? null }
          }),
        )
    return {
      id: o.id,
      ...(o.code ? { code: o.code } : {}),
      fromBranchId: a.branchId!,
      fromWarehouseId: b.fromWarehouseId,
      toBranchId: to.branch_id,
      toWarehouseId: b.toWarehouseId,
      relatedDocType: related?.type ?? null,
      relatedDocId: related?.id ?? null,
      note: b.note ?? null,
      lines: b.lines.map((l, i) => {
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
      }),
      clientUuid: o.clientUuid,
      createdBy: o.createdBy ?? a.userId,
      sentBy: a.userId,
      source: 'web',
    }
  }

  private async inputOf(x: Row): Promise<TransferInput> {
    const lines = await this.pool.query(
      `SELECT product_id, qty::text, note, serials FROM transfer_lines WHERE transfer_id = $1 ORDER BY line_no`,
      [x.id],
    )
    const rel = await relatedDocView(this.pool, x.related_doc_type as string, x.related_doc_id as string)
    return {
      fromWarehouseId: x.from_warehouse_id,
      toWarehouseId: x.to_warehouse_id,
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

  /** Sau khi gửi: báo chi nhánh nhận; phiếu thay cho phiếu chuyển bị lệch → ghi mã phiếu mới vào báo lệch cũ. */
  private async afterSend(a: AuthContext, r: PostResult, doc: TransferDoc) {
    await this.notify.send(this.pool, {
      template: 'transfer.sent',
      branchId: doc.toBranchId,
      permission: 'inventory.transfer.receive',
      data: { transferId: r.docId, code: r.code, fromBranchId: doc.fromBranchId },
    })
    if (doc.relatedDocType === 'CH' && doc.relatedDocId)
      await this.pool.query(
        `UPDATE transfer_discrepancies SET related_doc_type = 'CH', related_doc_id = $2,
           resolution_note = COALESCE(resolution_note || ' · ', '') || 'Lập phiếu mới ' || $3
         WHERE transfer_id = $1 AND related_doc_id IS NULL
           AND id = (SELECT id FROM transfer_discrepancies WHERE transfer_id = $1 ORDER BY reported_at DESC LIMIT 1)`,
        [doc.relatedDocId, r.docId, r.code],
      )
  }

  // ───────────── Lệnh ─────────────

  /** Tạo phiếu: draft (phiếu tạm) | send (gửi luôn → Đang chuyển). */
  async create(a: AuthContext, key: string, action: 'draft' | 'send', b: TransferInput): Promise<PostResult> {
    need(a, 'inventory.transfer.create')
    if (action === 'send') {
      const done = await prior(this.pool, key, 'CH')
      if (done) return done
      const doc = await this.buildDoc(a, b, { id: key, clientUuid: key, lineKey: key })
      const r = await this.engine.post(transferSendHandler, doc, {
        clientUuid: key,
        actorId: a.userId,
        branchId: a.branchId!,
        ...(a.deviceId ? { deviceId: a.deviceId } : {}),
        source: 'web',
      })
      await this.afterSend(a, r, doc)
      return r
    }
    const old = await this.pool.query(`SELECT id FROM transfers WHERE client_uuid = $1`, [key])
    if (old.rows[0]) return this.result(old.rows[0].id as string)
    const doc = await this.buildDoc(a, b, { id: key, clientUuid: key, lineKey: key, draft: true })
    await withTx(this.pool, async (tx) => {
      const code = await this.codes.next(tx, 'CH')
      await writeTransfer(tx, doc, { id: key, code, status: 'DRAFT', txnTime: new Date(), posted: false })
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'CREATE',
        entityType: 'transfers',
        entityId: key,
        entityCode: code,
        branchId: a.branchId,
      })
    })
    return this.result(key)
  }

  /** Sửa phiếu tạm. If-Match (updatedAt lúc mở) khác bản đang lưu → VERSION_CONFLICT (S21). */
  async updateDraft(a: AuthContext, id: string, b: TransferInput, expectedUpdatedAt?: string | null) {
    need(a, 'inventory.transfer.update')
    const x = await this.row(id)
    this.sender(a, x)
    if (x.status !== 'DRAFT') throw new DomainError('DOC_STATUS_INVALID', 'Chỉ sửa được phiếu tạm')
    const doc = await this.buildDoc(a, b, {
      id,
      clientUuid: x.client_uuid as string,
      lineKey: `${id}:${randomUUID()}`,
      createdBy: x.created_by as string,
      draft: true,
    })
    const updatedAt = await withTx(this.pool, async (tx) => {
      const cur = await this.row(id, tx, true)
      if (cur.status !== 'DRAFT') throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
      await checkDraftVersion(tx, 'transfers', id, expectedUpdatedAt)
      await writeTransfer(tx, doc, { id, code: x.code, status: 'DRAFT', txnTime: new Date(), posted: false })
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: 'transfers',
        entityId: id,
        entityCode: x.code,
        branchId: a.branchId,
      })
      return draftUpdatedAt(tx, 'transfers', id)
    })
    return { ...(await this.result(id)), updatedAt }
  }

  /** Gửi phiếu tạm: trừ kho chuyển, giá chuyển = giá vốn CN chuyển lúc gửi. */
  async send(a: AuthContext, key: string, id: string): Promise<PostResult> {
    need(a, 'inventory.transfer.create')
    const done = await prior(this.pool, key, 'CH')
    if (done) return done
    const x = await this.row(id)
    this.sender(a, x)
    if (x.status !== 'DRAFT') throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
    const doc = await this.buildDoc(a, await this.inputOf(x), {
      id,
      clientUuid: x.client_uuid as string,
      lineKey: key,
      code: x.code,
      createdBy: x.created_by as string,
    })
    const r = await this.engine.post(transferSendHandler, doc, {
      clientUuid: key,
      actorId: a.userId,
      branchId: a.branchId!,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
      source: 'web',
    })
    await this.afterSend(a, r, doc)
    return r
  }

  /** Nhận hàng (chi nhánh nhận): nhận đúng SL trên phiếu — không sửa SL, không sửa giá. */
  async receive(a: AuthContext, key: string, id: string, b: { note?: string | null }): Promise<PostResult> {
    need(a, 'inventory.transfer.receive')
    const done = await prior(this.pool, key, 'CHN')
    if (done) return done
    const x = await this.row(id)
    this.receiver(a, x)
    if (x.status !== 'IN_TRANSIT')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không ở trạng thái Đang chuyển')
    if (x.has_discrepancy)
      throw new DomainError(
        'TRANSFER_HAS_DISCREPANCY',
        'Phiếu đang có báo lệch — xử lý hoặc gỡ báo lệch trước khi nhận',
      )
    const lines = await this.pool.query<{
      id: string
      base_product_id: string
      base_qty: string
      value: string
    }>(
      `SELECT id, base_product_id, base_qty::text, value::text FROM transfer_lines WHERE transfer_id = $1 ORDER BY line_no`,
      [id],
    )
    return this.engine.post(
      transferReceiveHandler,
      {
        id,
        code: x.code,
        toBranchId: x.to_branch_id,
        toWarehouseId: x.to_warehouse_id,
        lines: lines.rows.map((l) => ({
          lineId: l.id,
          baseProductId: l.base_product_id,
          baseQty: s(l.base_qty)!,
          value: s(l.value)!,
        })),
        noteReceive: b.note ?? null,
        receivedBy: a.userId,
      },
      {
        clientUuid: key,
        actorId: a.userId,
        branchId: a.branchId!,
        ...(a.deviceId ? { deviceId: a.deviceId } : {}),
        source: 'web',
      },
    )
  }

  /** Hủy (chi nhánh chuyển): phiếu tạm → đổi trạng thái; Đang chuyển → đảo dòng xuất tại lúc hủy; Đã nhận → chặn. */
  async cancel(a: AuthContext, key: string, id: string, reason: string): Promise<PostResult> {
    need(a, 'inventory.transfer.cancel')
    const x = await this.row(id)
    this.sender(a, x)
    if (x.status === 'RECEIVED')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đã nhận không hủy được — lập phiếu chuyển ngược')
    if (x.status === 'DRAFT') {
      await withTx(this.pool, async (tx) => {
        await tx.query(
          `UPDATE transfers SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, updated_at = now()
           WHERE id = $1 AND status = 'DRAFT'`,
          [id, a.userId, reason],
        )
        await this.audit.write(tx, a, {
          module: 'inventory',
          action: 'CANCEL',
          entityType: 'transfers',
          entityId: id,
          entityCode: x.code,
          branchId: a.branchId,
          after: { reason },
        })
      })
      return this.result(id)
    }
    const r = await this.engine.cancel('CH', id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers: false,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
    await this.pool.query(`UPDATE transfers SET cancelled_by = $2 WHERE id = $1 AND cancelled_by IS NULL`, [
      id,
      a.userId,
    ])
    await this.pool.query(
      `UPDATE transfer_discrepancies SET resolved_by = $2 WHERE transfer_id = $1 AND status = 'RESOLVED' AND resolved_by IS NULL`,
      [id, a.userId],
    )
    return r
  }

  /** Báo lệch (chi nhánh nhận): ghi chú bắt buộc; phiếu vẫn Đang chuyển, gắn cờ; thông báo bên chuyển + quản lý 2 chi nhánh. */
  async reportDiscrepancy(a: AuthContext, id: string, b: { note: string; images?: string[] }) {
    need(a, 'inventory.transfer.receive')
    const note = b.note?.trim()
    if (!note)
      throw new DomainError('VALIDATION_FAILED', 'Báo lệch phải ghi chú (thiếu / thừa / hỏng hàng gì)')
    const did = randomUUID()
    const x = await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.receiver(a, x)
      if (x.status !== 'IN_TRANSIT')
        throw new DomainError('DOC_STATUS_INVALID', 'Chỉ báo lệch phiếu đang chuyển')
      if (x.has_discrepancy) throw new DomainError('VALIDATION_FAILED', 'Phiếu đã có báo lệch đang mở')
      await tx.query(
        `INSERT INTO transfer_discrepancies(id, transfer_id, reported_by, reported_at, note, images)
         VALUES ($1,$2,$3,now(),$4,$5)`,
        [did, id, a.userId, note, b.images?.length ? b.images : null],
      )
      await tx.query(`UPDATE transfers SET has_discrepancy = true, updated_at = now() WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: 'transfer_discrepancies',
        entityId: did,
        entityCode: x.code,
        branchId: a.branchId,
        after: { note },
      })
      return x
    })
    const data = { transferId: id, code: x.code, note }
    for (const [branchId, permission] of [
      [x.branch_id, 'inventory.transfer.cancel'],
      [x.branch_id, 'inventory.transfer_discrepancy.resolve'],
      [x.to_branch_id, 'inventory.transfer_discrepancy.resolve'],
    ] as const)
      await this.notify.send(this.pool, {
        template: 'transfer.discrepancy_reported',
        branchId,
        permission,
        data,
      })
    return this.get(a, id)
  }

  /** Gỡ / đóng báo lệch (bên nhận kiểm lại thấy đúng, hoặc quản lý ghi cách xử lý + chứng từ liên quan). */
  async resolveDiscrepancy(
    a: AuthContext,
    id: string,
    did: string,
    b: { resolutionNote: string; relatedDocCode?: string | null },
  ) {
    const x = await this.row(id)
    this.party(a, x)
    const canResolve =
      a.permissions.has('inventory.transfer_discrepancy.resolve') ||
      (x.to_branch_id === a.branchId && a.permissions.has('inventory.transfer.receive'))
    if (!canResolve) need(a, 'inventory.transfer_discrepancy.resolve')
    const note = b.resolutionNote?.trim()
    if (!note) throw new DomainError('VALIDATION_FAILED', 'Ghi cách xử lý báo lệch')
    const related = await resolveRelatedDoc(this.pool, x.branch_id, b.relatedDocCode)
    await withTx(this.pool, async (tx) => {
      await this.row(id, tx, true)
      const r = await tx.query(
        `UPDATE transfer_discrepancies SET status = 'RESOLVED', resolved_by = $3, resolved_at = now(), resolution_note = $4,
           related_doc_type = $5, related_doc_id = $6
         WHERE id = $1 AND transfer_id = $2 AND status = 'OPEN'`,
        [did, id, a.userId, note, related?.type ?? null, related?.id ?? null],
      )
      if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Không có báo lệch đang mở này')
      await tx.query(`UPDATE transfers SET has_discrepancy = false, updated_at = now() WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: 'transfer_discrepancies',
        entityId: did,
        entityCode: x.code,
        branchId: a.branchId,
        after: { resolutionNote: note, relatedDoc: related?.code ?? null },
      })
    })
    return this.get(a, id)
  }

  async copy(a: AuthContext, key: string, id: string) {
    const x = await this.row(id)
    this.sender(a, x)
    return this.create(a, key, 'draft', await this.inputOf(x))
  }

  // ───────────── Đọc ─────────────

  /** Nơi nhận: mọi chi nhánh đang hoạt động + kho đang hoạt động (chọn khi lập phiếu; không cần quyền xem chi nhánh). */
  async targets(a: AuthContext) {
    need(a, 'inventory.transfer.view')
    const r = await this.pool.query<{
      bid: string
      bname: string
      wid: string
      wname: string
      is_default: boolean
    }>(
      `SELECT b.id AS bid, b.name AS bname, w.id AS wid, w.name AS wname, w.is_default
       FROM branches b JOIN warehouses w ON w.branch_id = b.id
       WHERE b.status = 'ACTIVE' AND w.status = 'ACTIVE' ORDER BY b.code, w.is_default DESC, w.name`,
    )
    const out: {
      branchId: string
      branchName: string
      warehouses: { id: string; name: string; isDefault: boolean }[]
    }[] = []
    for (const x of r.rows) {
      let b = out.find((o) => o.branchId === x.bid)
      if (!b) out.push((b = { branchId: x.bid, branchName: x.bname, warehouses: [] }))
      b.warehouses.push({ id: x.wid, name: x.wname, isDefault: x.is_default })
    }
    return { items: out }
  }

  async list(
    a: AuthContext,
    q: {
      direction?: 'out' | 'in' | 'all'
      from?: string
      to?: string
      status?: string
      q?: string
      discrepancy?: boolean
      /** H11 (KV-062): lọc người tạo; lọc thời gian theo ngày chuyển (mặc định) hoặc ngày nhận. */
      createdBy?: string
      dateBy?: 'sent' | 'received'
      cursor?: string
      limit?: number
    },
  ) {
    need(a, 'inventory.transfer.view')
    const limit = Math.min(q.limit ?? 50, 200)
    const dir = q.direction ?? 'all'
    const r = await this.pool.query(
      `SELECT t.id, t.code, t.status, t.txn_time, t.sent_at, t.received_at, t.branch_id, t.to_branch_id,
         fb.name AS from_branch_name, tb.name AS to_branch_name, fw.name AS from_wh_name, tw.name AS to_wh_name,
         t.total_qty::text, t.total_value::text, t.has_discrepancy, t.note,
         uc.display_name AS created_by_name, us.display_name AS sent_by_name, ur.display_name AS received_by_name,
         (SELECT COUNT(DISTINCT l.product_id)::int FROM transfer_lines l WHERE l.transfer_id = t.id) AS item_count
       FROM transfers t JOIN branches fb ON fb.id = t.branch_id JOIN branches tb ON tb.id = t.to_branch_id
       JOIN warehouses fw ON fw.id = t.from_warehouse_id JOIN warehouses tw ON tw.id = t.to_warehouse_id
       LEFT JOIN users uc ON uc.id = t.created_by LEFT JOIN users us ON us.id = t.sent_by
       LEFT JOIN users ur ON ur.id = t.received_by
       WHERE (($2 IN ('out','all') AND t.branch_id = $1) OR ($2 IN ('in','all') AND t.to_branch_id = $1 AND t.status <> 'DRAFT'))
         AND ($3::date IS NULL OR (CASE WHEN $11::text = 'received' THEN t.received_at ELSE t.txn_time END
              AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $3)
         AND ($4::date IS NULL OR (CASE WHEN $11::text = 'received' THEN t.received_at ELSE t.txn_time END
              AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $4)
         AND ($10::uuid[] IS NULL OR t.created_by = ANY($10))${ownDocSql(a, ['t.created_by', 't.sent_by', 't.received_by'], `(t.to_branch_id = $1 AND t.status = 'IN_TRANSIT')`)}
         AND ($5::text IS NULL OR t.status = ANY(string_to_array($5, ',')))
         AND ($6::text IS NULL OR ${textMatchSql(['t.code', 't.note'], '$6')}
              OR EXISTS (SELECT 1 FROM transfer_lines l JOIN products p ON p.id = l.product_id
                         WHERE l.transfer_id = t.id AND ${productMatchSql('p', '$6')}))
         AND ($7::bool IS NULL OR t.has_discrepancy = $7)
         AND ($8::text IS NULL OR (t.txn_time, t.id) < (split_part($8, '|', 1)::timestamptz, split_part($8, '|', 2)::uuid))
       ORDER BY t.txn_time DESC, t.id DESC LIMIT $9`,
      [
        a.branchId,
        dir,
        q.from ?? null,
        q.to ?? null,
        q.status || null,
        q.q || null,
        q.discrepancy ?? null,
        q.cursor ?? null,
        limit + 1,
        idList(q.createdBy),
        q.dateBy ?? 'sent',
      ],
    )
    const showCost = a.permissions.has('cost.view')
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    const now = Date.now()
    return {
      items: rows.map((x) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        direction: x.branch_id === a.branchId ? 'out' : 'in',
        txnTime: (x.txn_time as Date).toISOString(),
        sentAt: x.sent_at ? (x.sent_at as Date).toISOString() : null,
        receivedAt: x.received_at ? (x.received_at as Date).toISOString() : null,
        fromBranchName: x.from_branch_name as string,
        fromWarehouseName: x.from_wh_name as string,
        toBranchName: x.to_branch_name as string,
        toWarehouseName: x.to_wh_name as string,
        totalQty: s(x.total_qty)!,
        ...(showCost ? { totalValue: s(x.total_value)! } : {}),
        hasDiscrepancy: x.has_discrepancy as boolean,
        /** QĐ-04: nhận đúng số trên phiếu → SL nhận = SL chuyển khi đã nhận (lệch xử lý bằng chứng từ riêng). */
        receivedQty: x.status === 'RECEIVED' ? s(x.total_qty)! : '0',
        itemCount: x.item_count as number,
        createdByName: (x.created_by_name as string) ?? null,
        sentByName: (x.sent_by_name as string) ?? null,
        receivedByName: (x.received_by_name as string) ?? null,
        overdue:
          x.status === 'IN_TRANSIT' &&
          !!x.sent_at &&
          now - (x.sent_at as Date).getTime() > OVERDUE_DAYS * 24 * 3600 * 1000,
        note: (x.note as string) ?? null,
      })),
      nextCursor:
        r.rows.length > limit && last
          ? `${(last.txn_time as Date).toISOString()}|${last.id as string}`
          : null,
    }
  }

  /** Tổng quan: phiếu chờ nhận / có báo lệch / quá hạn (chi nhánh đang làm việc). */
  async pending(a: AuthContext) {
    need(a, 'inventory.transfer.view')
    const r = await this.pool.query<{
      incoming: number
      discrepancy: number
      overdue: number
      outgoing: number
    }>(
      `SELECT count(*) FILTER (WHERE to_branch_id = $1)::int AS incoming,
              count(*) FILTER (WHERE has_discrepancy)::int AS discrepancy,
              count(*) FILTER (WHERE sent_at < now() - make_interval(days => $2))::int AS overdue,
              count(*) FILTER (WHERE branch_id = $1)::int AS outgoing
       FROM transfers WHERE status = 'IN_TRANSIT' AND (branch_id = $1 OR to_branch_id = $1)`,
      [a.branchId, OVERDUE_DAYS],
    )
    return { ...r.rows[0]!, overdueDays: OVERDUE_DAYS }
  }

  async get(a: AuthContext, id: string) {
    need(a, 'inventory.transfer.view')
    const r = await this.pool.query(
      `SELECT t.*, fb.name AS from_branch_name, tb.name AS to_branch_name, fw.name AS from_wh_name, tw.name AS to_wh_name,
         cu.display_name AS created_by_name, su.display_name AS sent_by_name, ru.display_name AS received_by_name
       FROM transfers t JOIN branches fb ON fb.id = t.branch_id JOIN branches tb ON tb.id = t.to_branch_id
       JOIN warehouses fw ON fw.id = t.from_warehouse_id JOIN warehouses tw ON tw.id = t.to_warehouse_id
       LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users su ON su.id = t.sent_by
       LEFT JOIN users ru ON ru.id = t.received_by
       WHERE t.id = $1`,
      [id],
    )
    const x = r.rows[0] as Row | undefined
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu chuyển hàng')
    this.party(a, x)
    // CR-059: phiếu của nhân viên khác chỉ mở được khi có quyền — trừ phiếu đang tới chi nhánh mình (để nhận hàng).
    if (!(x.to_branch_id === a.branchId && x.status === 'IN_TRANSIT'))
      assertOwnBackDoc(
        a,
        [x.created_by as string, x.sent_by as string, x.received_by as string],
        'phiếu chuyển hàng',
      )
    if (x.status === 'DRAFT') this.sender(a, x)
    const showCost = a.permissions.has('cost.view')
    const lines = await this.pool.query(
      `SELECT l.*, l.qty::text AS q, l.base_qty::text AS bq, l.transfer_price::text AS tp, l.value::text AS v,
         p.code, p.full_name, p.unit_name, p.is_serial_tracked
       FROM transfer_lines l JOIN products p ON p.id = l.product_id WHERE l.transfer_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const disc = await this.pool.query(
      `SELECT d.*, ru.display_name AS reported_by_name, so.display_name AS resolved_by_name
       FROM transfer_discrepancies d LEFT JOIN users ru ON ru.id = d.reported_by LEFT JOIN users so ON so.id = d.resolved_by
       WHERE d.transfer_id = $1 ORDER BY d.reported_at`,
      [id],
    )
    const sentAt = x.sent_at as Date | null
    return {
      id,
      code: x.code,
      status: x.status,
      direction: x.branch_id === a.branchId ? 'out' : 'in',
      txnTime: (x.txn_time as Date).toISOString(),
      updatedAt: (x.updated_at as Date).toISOString(),
      sentAt: sentAt ? sentAt.toISOString() : null,
      receivedAt: x.received_at ? (x.received_at as Date).toISOString() : null,
      fromBranchId: x.branch_id,
      fromBranchName: x.from_branch_name as string,
      fromWarehouseId: x.from_warehouse_id,
      fromWarehouseName: x.from_wh_name as string,
      toBranchId: x.to_branch_id,
      toBranchName: x.to_branch_name as string,
      toWarehouseId: x.to_warehouse_id,
      toWarehouseName: x.to_wh_name as string,
      createdByName: (x.created_by_name as string) ?? null,
      sentByName: (x.sent_by_name as string) ?? null,
      receivedByName: (x.received_by_name as string) ?? null,
      note: (x.note as string) ?? null,
      noteReceive: (x.note_receive as string) ?? null,
      relatedDoc: await relatedDocView(this.pool, x.related_doc_type as string, x.related_doc_id as string),
      hasDiscrepancy: x.has_discrepancy,
      overdue:
        x.status === 'IN_TRANSIT' &&
        !!sentAt &&
        Date.now() - sentAt.getTime() > OVERDUE_DAYS * 24 * 3600 * 1000,
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: (x.cancel_reason as string) ?? null,
      totalQty: s(x.total_qty)!,
      ...(showCost
        ? { totalValue: s(x.total_value)!, priceLockedMismatch: x.price_locked_mismatch as boolean }
        : {}),
      lines: lines.rows.map((l) => ({
        id: l.id as string,
        lineNo: l.line_no as number,
        productId: l.product_id as string,
        productCode: l.code as string,
        productName: l.full_name as string,
        unitName: l.unit_name as string,
        qty: s(l.q)!,
        baseQty: s(l.bq)!,
        note: (l.note as string) ?? null,
        isSerialTracked: l.is_serial_tracked === true,
        serials: (l.serials as string[] | null) ?? null,
        ...(showCost ? { transferPrice: s(l.tp)!, value: s(l.v)! } : {}),
      })),
      discrepancies: await Promise.all(
        disc.rows.map(async (d) => ({
          id: d.id as string,
          status: d.status as string,
          note: d.note as string,
          images: (d.images as string[] | null) ?? [],
          reportedAt: (d.reported_at as Date).toISOString(),
          reportedByName: (d.reported_by_name as string) ?? null,
          resolvedAt: d.resolved_at ? (d.resolved_at as Date).toISOString() : null,
          resolvedByName: (d.resolved_by_name as string) ?? null,
          resolutionNote: (d.resolution_note as string) ?? null,
          relatedDoc: await relatedDocView(
            this.pool,
            d.related_doc_type as string,
            d.related_doc_id as string,
          ),
        })),
      ),
    }
  }
}
