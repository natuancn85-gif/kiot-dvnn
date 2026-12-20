/**
 * Phiếu nhập hàng (S09): phiếu tạm → hoàn thành (ghi 3 sổ qua POSTING_ENGINE), hủy (đảo tại lúc hủy — QĐ-11),
 * mở phiếu sửa (giữ mã, tăng phiên bản), sao chép, xem trước, cập nhật giá bán, đọc dòng từ Excel.
 */
import { createHash } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import ExcelJS from 'exceljs'
import { DomainError, type PaymentMethod, type PermissionKey } from '@kiot/contracts'
import { GENERAL_PRICE_BOOK, sheetNumber, toD } from '@kiot/domain-core'
import { CashQuery, type PostResult, type PostingEngine, StockQuery, chuanSerial } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { FundsService } from '../cashbook'
import {
  CatalogQuery,
  PriceBookUpdater,
  PriceBooksService,
  PriceSources,
  serialsForLines,
  productMatchSql,
} from '../catalog'
import { PartnerDirectory } from '../partners'
import {
  AuditService,
  type AuthContext,
  checkDraftVersion,
  draftUpdatedAt,
  POSTING_ENGINE,
  PlatformCodes,
  SettingsService,
  idList,
  assertXlsxSafe,
  textMatchSql,
  assertOwnBackDoc,
  ownDocSql,
} from '../platform'
import { type ReceiptCostInput, type ReceiptLineInput, computeReceipt } from './calc'
import { type PurchaseDoc, purchaseReceiptHandler, writeReceipt } from './handler'
import { PurchaseQuery } from './purchase.query'

export interface ReceiptInput {
  warehouseId: string
  supplierId?: string | null
  note?: string | null
  receivedBy?: string | null
  /** Số hóa đơn đầu vào của NCC (vòng 6, CR-026). */
  supplierInvoiceNo?: string | null
  lines: ReceiptLineInput[]
  discount?: string | null
  discountRatio?: string | null
  costs?: ReceiptCostInput[]
  payment?: { amount: string; fundId: string; method?: PaymentMethod } | null
}

/** id tất định từ khóa lệnh (gửi lại cùng khóa → cùng nội dung → bộ ghi sổ trả kết quả cũ). */
const detId = (key: string, i: number) => {
  const h = createHash('sha256').update(`${key}:${i}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const s = (v: unknown) => (v === null || v === undefined ? null : toD(v as string).toString())

/** Có số > 0 (ô trống / null = không). */
const pos = (v?: string | null): boolean => v !== null && v !== undefined && v !== '' && toD(v).gt(0)

@Injectable()
export class PurchaseReceiptsService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly funds: FundsService,
    private readonly settings: SettingsService,
    private readonly codes: PlatformCodes,
    private readonly audit: AuditService,
    private readonly priceBooks: PriceBooksService,
    private readonly updater: PriceBookUpdater,
  ) {}

  onModuleInit(): void {
    this.engine.register(purchaseReceiptHandler)
    PriceSources.setLastPurchase((db, branchId, ids) => PurchaseQuery.lastPurchasePrices(db, branchId, ids))
  }

  private need(a: AuthContext, ...keys: PermissionKey[]) {
    const missing = keys.filter((k) => !a.permissions.has(k))
    if (missing.length)
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
  }
  private meta(a: AuthContext, clientUuid: string) {
    return {
      clientUuid,
      actorId: a.userId,
      branchId: a.branchId!,
      deviceId: a.deviceId,
      source: 'web' as const,
    }
  }

  /** Kiểm + tính đủ phiếu (dùng cho xem trước, phiếu tạm, ghi sổ). */
  private async buildDoc(
    a: AuthContext,
    b: ReceiptInput,
    o: { id: string; clientUuid: string; presetCode?: string | null; lineKey: string; draft?: boolean },
  ): Promise<PurchaseDoc> {
    const branchId = a.branchId!
    const wh = (
      await this.pool.query(`SELECT branch_id, status FROM warehouses WHERE id = $1`, [b.warehouseId])
    ).rows[0]
    if (!wh) throw new DomainError('NOT_FOUND', 'Không tìm thấy kho')
    if (wh.branch_id !== branchId) throw new DomainError('BRANCH_SCOPE_DENIED', 'Kho thuộc chi nhánh khác')
    if (wh.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', 'Kho đã ngừng hoạt động')
    let supplierName: string | null = null
    if (b.supplierId)
      supplierName = (
        await PartnerDirectory.requireForDocument(this.pool, 'SUPPLIER', b.supplierId, branchId)
      ).name
    if (!b.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu nhập cần ít nhất 1 dòng hàng')
    const products = await CatalogQuery.getProductsForDocument(
      this.pool,
      b.lines.map((l) => l.productId),
      branchId,
    )
    for (const [i, l] of b.lines.entries()) {
      const p = products.get(l.productId)!
      if (p.deleted) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: hàng ${p.code} đã bị xóa`)
      if (p.type !== 'GOODS')
        throw new DomainError(
          'VALIDATION_FAILED',
          `Dòng ${i + 1}: ${p.code} là dịch vụ / combo — không nhập kho`,
        )
    }
    // CR-054 (rà gian lận 05/12/2026): quyền "Xem và sửa giá nhập" trước đây không được kiểm ở đâu — nhân viên kho gõ giá
    // nhập tùy ý (đẩy giá vốn, lấy cớ trả tiền NCC). Không có quyền: giá nhập phải đúng giá nhập gần nhất, không giảm giá.
    // Phiếu tạm không ghi sổ → lưu được; người có quyền hoàn thành.
    if (!o.draft && !a.isOwner && !a.permissions.has('purchasing.price.view')) {
      const last = await PurchaseQuery.lastPurchasePrices(this.pool, branchId, [
        ...new Set([...products.values()].map((p) => p.baseProductId)),
      ])
      for (const [i, l] of b.lines.entries()) {
        const p = products.get(l.productId)!
        const lp = last.get(p.baseProductId)
        const tag = `Dòng ${i + 1} (${p.code})`
        if (!lp)
          throw new DomainError(
            'PERMISSION_DENIED',
            `${tag}: hàng chưa từng nhập — cần người có quyền "Xem và sửa giá nhập" nhập giá lần đầu (lưu phiếu tạm)`,
          )
        const unit = toD(l.unitPrice).div(p.conversionValue).toDecimalPlaces(4)
        if (!unit.eq(lp))
          throw new DomainError(
            'PERMISSION_DENIED',
            `${tag}: giá nhập khác giá nhập gần nhất (${lp.times(p.conversionValue).toString()}) — cần quyền "Xem và sửa giá nhập" (lưu phiếu tạm)`,
          )
        if (pos(l.lineDiscount) || pos(l.lineDiscountRatio))
          throw new DomainError('PERMISSION_DENIED', `${tag}: giảm giá nhập cần quyền "Xem và sửa giá nhập"`)
      }
      if (pos(b.discount) || pos(b.discountRatio))
        throw new DomainError('PERMISSION_DENIED', 'Giảm giá phiếu nhập cần quyền "Xem và sửa giá nhập"')
    }
    const costIds = (b.costs ?? []).map((c) => c.costTypeId)
    const ct = costIds.length
      ? await this.pool.query<{
          id: string
          name: string
          kind: 'SUPPLIER' | 'OTHER'
          refundable: boolean
          status: string
          value: string | null
          value_ratio: string | null
        }>(
          `SELECT id, name, kind, refundable, status, value::text, value_ratio::text
           FROM purchase_cost_types WHERE id = ANY($1::uuid[])`,
          [costIds],
        )
      : { rows: [] }
    // CR-054 (chạy thử 05/12/2026): chi phí nhập hàng cộng vào giá vốn + nợ NCC như giá nhập → không có quyền "Xem và sửa giá
    // nhập" thì chỉ được dùng đúng mức đã khai ở loại chi phí (không gõ số tùy ý).
    if (!o.draft && !a.isOwner && !a.permissions.has('purchasing.price.view'))
      for (const c of b.costs ?? []) {
        const t = ct.rows.find((x) => x.id === c.costTypeId)
        if (!t) continue
        const preset =
          t.value_ratio !== null
            ? pos(t.value_ratio) && pos(c.valueRatio) && toD(c.valueRatio!).eq(t.value_ratio) && !pos(c.value)
            : pos(t.value) && pos(c.value) && toD(c.value!).eq(t.value!) && !pos(c.valueRatio)
        if (!preset && (pos(c.value) || pos(c.valueRatio)))
          throw new DomainError(
            'PERMISSION_DENIED',
            `Chi phí nhập hàng "${t.name}" khác mức đã khai — cần quyền "Xem và sửa giá nhập" (lưu phiếu tạm)`,
          )
      }
    const costTypes = new Map(ct.rows.map((x) => [x.id, { kind: x.kind, refundable: x.refundable }]))
    const amounts = computeReceipt(
      {
        lines: b.lines,
        discount: b.discount,
        discountRatio: b.discountRatio,
        costs: b.costs,
        paid: b.payment?.amount,
      },
      products,
      costTypes,
    )
    let payment: PurchaseDoc['payment'] = null
    if (b.payment && amounts.paid.gt(0)) {
      // CR-054: trả tiền NCC = chi quỹ → cần quyền lập phiếu chi + được dùng tài khoản đó (trước đây nhân viên kho không có
      // quyền Sổ quỹ vẫn rút được tiền két qua phiếu nhập). Phiếu tạm chỉ ghi ý định; người hoàn thành phải có quyền.
      if (!o.draft && !a.isOwner && !a.permissions.has('cashbook.payment.create'))
        throw new DomainError(
          'PERMISSION_DENIED',
          'Trả tiền nhà cung cấp cần quyền lập phiếu chi (Sổ quỹ) — bỏ số tiền trả để ghi nợ NCC',
        )
      const f = await this.funds.assertUsable(this.pool, b.payment.fundId, branchId, a)
      payment = {
        fundId: f.id,
        fundIsCash: f.type === 'CASH',
        method:
          b.payment.method ?? (f.type === 'CASH' ? 'CASH' : f.type === 'BANK' ? 'BANK_TRANSFER' : 'WALLET'),
      }
    }
    if (!b.supplierId && amounts.paid.gt(0) && !amounts.debt.isZero())
      throw new DomainError(
        'VALIDATION_FAILED',
        'Không chọn NCC: trả đủ hoặc không trả (không ghi được công nợ)',
      )
    if (amounts.paid.gt(0) && amounts.paid.gt(amounts.totalPayable) && !b.supplierId)
      throw new DomainError('VALIDATION_FAILED', 'Tiền trả vượt số cần trả')
    return {
      id: o.id,
      presetCode: o.presetCode ?? null,
      branchId,
      warehouseId: b.warehouseId,
      supplierId: b.supplierId ?? null,
      supplierName,
      amounts,
      lineIds: amounts.lines.map((_, i) => detId(o.lineKey, i)),
      // CR-035: phiếu tạm giữ serial đã gõ (chưa kiểm đủ); nhập hàng → kiểm theo thiết lập chi nhánh.
      serials: o.draft
        ? b.lines.map((l) => (l.serials?.length ? chuanSerial(l.serials) : null))
        : serialsForLines(
            await this.settings.get<boolean>('serial_tracking_enabled', branchId),
            amounts.lines.map((l, i) => ({
              product: products.get(l.productId)!,
              baseQty: l.baseQty,
              serials: b.lines[i]?.serials ?? null,
            })),
          ),
      payment,
      blockOverdraft: await this.settings.get<boolean>('block_cash_overdraft'),
      note: b.note ?? null,
      receivedBy: b.receivedBy ?? null,
      supplierInvoiceNo: b.supplierInvoiceNo?.trim() || null,
      clientUuid: o.clientUuid,
      createdBy: a.userId,
      source: 'web',
    }
  }

  private async row(id: string, db: DbPool | DbClient = this.pool) {
    const r = await db.query(`SELECT * FROM purchase_receipts WHERE id = $1`, [id])
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu nhập')
    return x as Record<string, unknown> & { id: string; code: string; status: string; branch_id: string }
  }
  private own(a: AuthContext, x: { branch_id: string; created_by?: unknown; received_by?: unknown }) {
    if (x.branch_id !== a.branchId) throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    // CR-059: không có quyền xem giao dịch của nhân viên khác → chỉ thao tác phiếu của mình.
    assertOwnBackDoc(a, [x.created_by as string, x.received_by as string], 'phiếu nhập hàng')
  }

  /** Dữ liệu nhập của 1 phiếu đã lưu (để hoàn thành phiếu tạm / sao chép). */
  private async inputOf(id: string): Promise<ReceiptInput> {
    const x = await this.row(id)
    const lines = await this.pool.query(
      `SELECT product_id, qty::text, unit_price::text, line_discount::text, line_discount_ratio::text, note, serials
       FROM purchase_receipt_lines WHERE receipt_id = $1 ORDER BY line_no`,
      [id],
    )
    const costs = await this.pool.query(
      `SELECT cost_type_id, value::text, value_ratio::text FROM purchase_receipt_costs WHERE receipt_id = $1`,
      [id],
    )
    return {
      warehouseId: x.warehouse_id as string,
      supplierId: (x.supplier_id as string) ?? null,
      note: (x.note as string) ?? null,
      receivedBy: (x.received_by as string) ?? null,
      supplierInvoiceNo: (x.supplier_invoice_no as string) ?? null,
      lines: lines.rows.map((l) => ({
        productId: l.product_id,
        qty: s(l.qty)!,
        unitPrice: s(l.unit_price)!,
        ...(l.line_discount_ratio !== null
          ? { lineDiscountRatio: s(l.line_discount_ratio) }
          : { lineDiscount: s(l.line_discount) }),
        note: l.note,
        ...(l.serials?.length ? { serials: l.serials as string[] } : {}),
      })),
      ...(x.discount_ratio !== null ? { discountRatio: s(x.discount_ratio) } : { discount: s(x.discount) }),
      costs: costs.rows.map((c) =>
        c.value_ratio !== null
          ? { costTypeId: c.cost_type_id, valueRatio: s(c.value_ratio) }
          : { costTypeId: c.cost_type_id, value: s(c.value) },
      ),
      payment:
        x.paid_fund_id && toD(x.paid as string).gt(0)
          ? { amount: s(x.paid)!, fundId: x.paid_fund_id as string, method: x.paid_method as PaymentMethod }
          : null,
    }
  }

  // ───────────── Lệnh ─────────────

  /** Tạo phiếu: action = draft (lưu tạm, không ghi sổ) | complete (nhập hàng — ghi sổ). */
  async create(
    a: AuthContext,
    key: string,
    action: 'draft' | 'complete',
    b: ReceiptInput,
  ): Promise<PostResult> {
    this.need(a, 'purchasing.receipt.create')
    if (action === 'complete') {
      const doc = await this.buildDoc(a, b, { id: key, clientUuid: key, lineKey: key })
      return this.engine.post(purchaseReceiptHandler, doc, this.meta(a, key))
    }
    const old = await this.pool.query(`SELECT id FROM purchase_receipts WHERE client_uuid = $1`, [key])
    if (old.rows[0]) return this.draftResult(old.rows[0].id)
    const doc = await this.buildDoc(a, b, { id: key, clientUuid: key, lineKey: key, draft: true })
    await withTx(this.pool, async (tx) => {
      const code = await this.codes.next(tx, 'PN')
      await writeReceipt(tx, doc, {
        id: key,
        code,
        status: 'DRAFT',
        version: 1,
        txnTime: new Date(),
        posted: false,
      })
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'CREATE',
        entityType: 'purchase_receipt',
        entityId: key,
        entityCode: code,
        branchId: a.branchId,
      })
    })
    return this.draftResult(key)
  }

  private async draftResult(id: string): Promise<PostResult> {
    const x = await this.row(id)
    return {
      docId: id,
      code: x.code,
      status: x.status,
      version: x.version as number,
      txnTime: (x.txn_time as Date).toISOString(),
      warnings: [],
    }
  }

  /** Sửa phiếu tạm (ghi đè toàn bộ). If-Match (updatedAt lúc mở) khác bản đang lưu → VERSION_CONFLICT (S21). */
  async updateDraft(
    a: AuthContext,
    id: string,
    b: ReceiptInput,
    expectedUpdatedAt?: string | null,
  ): Promise<PostResult & { updatedAt: string }> {
    this.need(a, 'purchasing.receipt.create')
    const x = await this.row(id)
    this.own(a, x)
    if (x.status !== 'DRAFT')
      throw new DomainError('DOC_STATUS_INVALID', 'Chỉ sửa được phiếu tạm — phiếu đã nhập dùng "Mở phiếu"')
    const doc = await this.buildDoc(a, b, {
      id,
      clientUuid: x.client_uuid as string,
      lineKey: `${id}:${Date.now()}`,
      draft: true,
    })
    const updatedAt = await withTx(this.pool, async (tx) => {
      const cur = await tx.query(`SELECT status FROM purchase_receipts WHERE id = $1 FOR UPDATE`, [id])
      if (cur.rows[0]?.status !== 'DRAFT')
        throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
      await checkDraftVersion(tx, 'purchase_receipts', id, expectedUpdatedAt)
      await writeReceipt(tx, doc, {
        id,
        code: x.code,
        status: 'DRAFT',
        version: 1,
        txnTime: new Date(),
        posted: false,
      })
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'UPDATE',
        entityType: 'purchase_receipt',
        entityId: id,
        entityCode: x.code,
        branchId: a.branchId,
      })
      return draftUpdatedAt(tx, 'purchase_receipts', id)
    })
    return { ...(await this.draftResult(id)), updatedAt }
  }

  /** Hoàn thành phiếu tạm: giữ id + mã đã cấp. */
  async complete(a: AuthContext, key: string, id: string): Promise<PostResult> {
    this.need(a, 'purchasing.receipt.create')
    const x = await this.row(id)
    this.own(a, x)
    if (x.status !== 'DRAFT') {
      const done = await this.pool.query(`SELECT 1 FROM processed_client_events WHERE client_uuid = $1`, [
        key,
      ])
      if (!done.rowCount) throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
    }
    const input = await this.inputOf(id)
    const doc = await this.buildDoc(a, input, {
      id,
      clientUuid: x.client_uuid as string,
      presetCode: x.code,
      lineKey: key,
    })
    return this.engine.post(purchaseReceiptHandler, doc, this.meta(a, key))
  }

  /** Mở phiếu sửa (05 C4a): đảo bản cũ + ghi bản mới tại lúc sửa, giữ mã, tăng phiên bản. */
  async replace(a: AuthContext, key: string, id: string, b: ReceiptInput): Promise<PostResult> {
    this.need(a, 'purchasing.receipt.update')
    const x = await this.row(id)
    this.own(a, x)
    if (x.status !== 'COMPLETED') {
      const done = await this.pool.query(`SELECT 1 FROM processed_client_events WHERE client_uuid = $1`, [
        key,
      ])
      if (!done.rowCount) throw new DomainError('DOC_STATUS_INVALID', 'Chỉ mở được phiếu đã nhập hàng')
    }
    const doc = await this.buildDoc(a, b, { id, clientUuid: key, lineKey: key })
    return this.engine.replace(purchaseReceiptHandler, id, doc, this.meta(a, key))
  }

  /** Hủy: phiếu tạm → chỉ đổi trạng thái; đã nhập → ghi đảo tại lúc hủy (chặn khi tồn không đủ — STOCK_INSUFFICIENT). */
  async cancel(a: AuthContext, key: string, id: string, reason: string, cancelLinkedVouchers = true) {
    this.need(a, 'purchasing.receipt.cancel')
    const x = await this.row(id)
    this.own(a, x)
    // CR-044 (T7): hủy lần 2 → "Phiếu đã hủy" (trước đây phiếu tạm đã hủy rơi xuống bộ ghi sổ → 404 lộ id).
    // Gửi lại đúng lệnh đã xử lý (cùng Idempotency-Key) thì bộ ghi sổ trả kết quả cũ.
    if (x.status === 'CANCELLED') {
      const done = await this.pool.query(`SELECT 1 FROM processed_client_events WHERE client_uuid = $1`, [
        key,
      ])
      if (!done.rowCount) throw new DomainError('DOC_STATUS_INVALID', `Phiếu nhập ${x.code as string} đã hủy`)
    }
    if (x.status === 'DRAFT') {
      await withTx(this.pool, async (tx) => {
        await tx.query(
          `UPDATE purchase_receipts SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, updated_at = now()
           WHERE id = $1 AND status = 'DRAFT'`,
          [id, a.userId, reason],
        )
        await this.audit.write(tx, a, {
          module: 'purchasing',
          action: 'CANCEL',
          entityType: 'purchase_receipt',
          entityId: id,
          entityCode: x.code,
          branchId: a.branchId,
          after: { reason },
        })
      })
      return this.draftResult(id)
    }
    const r = await this.engine.cancel('PN', id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers,
      deviceId: a.deviceId,
    })
    await this.pool.query(
      `UPDATE purchase_receipts SET cancelled_by = $2 WHERE id = $1 AND cancelled_by IS NULL`,
      [id, a.userId],
    )
    return r
  }

  /** Sao chép → phiếu tạm mới (không kèm thanh toán). */
  async copy(a: AuthContext, key: string, id: string): Promise<PostResult> {
    const x = await this.row(id)
    this.own(a, x)
    const input = await this.inputOf(id)
    return this.create(a, key, 'draft', { ...input, payment: null, note: input.note })
  }

  async updateInfo(
    a: AuthContext,
    id: string,
    b: { note?: string | null; receivedBy?: string | null; supplierInvoiceNo?: string | null },
  ) {
    this.need(a, 'purchasing.receipt.update')
    const x = await this.row(id)
    this.own(a, x)
    if (x.status === 'CANCELLED')
      throw new DomainError(
        'DOC_STATUS_INVALID',
        `Phiếu nhập ${x.code as string} đã hủy — không sửa thông tin được`,
      )
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE purchase_receipts SET note = $2, received_by = $3, supplier_invoice_no = $4, updated_at = now() WHERE id = $1`,
        [
          id,
          b.note === undefined ? x.note : b.note,
          b.receivedBy === undefined ? x.received_by : b.receivedBy,
          b.supplierInvoiceNo === undefined ? x.supplier_invoice_no : b.supplierInvoiceNo?.trim() || null,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'UPDATE',
        entityType: 'purchase_receipt',
        entityId: id,
        entityCode: x.code,
        branchId: a.branchId,
        before: { note: x.note, receivedBy: x.received_by, supplierInvoiceNo: x.supplier_invoice_no },
        after: b,
      })
    })
  }

  // ───────────── Đọc ─────────────

  /** Xem trước: tổng tiền, phân bổ, giá nhập / đơn vị cơ bản; giá vốn dự kiến chỉ khi có quyền cost.view. */
  async preview(a: AuthContext, b: ReceiptInput) {
    const doc = await this.buildDoc(a, b, {
      id: '00000000-0000-0000-0000-000000000000',
      clientUuid: '',
      lineKey: 'preview',
    })
    const showCost = a.permissions.has('cost.view')
    const costs = showCost
      ? new Map(
          (
            await StockQuery.branchCost(this.pool, {
              branchId: a.branchId!,
              productIds: [...new Set(doc.amounts.lines.map((l) => l.baseProductId))],
            })
          ).map((c) => [c.productId, c]),
        )
      : null
    return {
      ...this.totalsOf(doc),
      lines: doc.amounts.lines.map((l) => {
        const c = costs?.get(l.baseProductId)
        return {
          productId: l.productId,
          qty: l.qty.toString(),
          baseQty: l.baseQty.toString(),
          unitPrice: l.unitPrice.toString(),
          lineAmount: l.lineAmount.toString(),
          lineDiscount: l.lineDiscount.toString(),
          allocatedDiscount: l.allocatedDiscount.toString(),
          allocatedCost: l.allocatedCost.toString(),
          stockValue: l.stockValue.toString(),
          unitCostIn: l.unitCostIn.toString(),
          ...(c
            ? {
                currentCost: c.avgCost.toString(),
                expectedCost: c.onHand.plus(l.baseQty).gt(0)
                  ? toD(c.value)
                      .plus(l.stockValue)
                      .div(c.onHand.plus(l.baseQty))
                      .toDecimalPlaces(6)
                      .toString()
                  : l.unitCostIn.toString(),
              }
            : {}),
        }
      }),
      costs: doc.amounts.costs.map((c) => ({
        costTypeId: c.costTypeId,
        value: c.value.toString(),
        isSupplierExpense: c.isSupplierExpense,
      })),
    }
  }

  private totalsOf(doc: PurchaseDoc) {
    const t = doc.amounts
    return {
      totals: {
        totalGoods: t.totalGoods.toString(),
        discount: t.discount.toString(),
        supplierCosts: t.supplierCosts.toString(),
        otherCosts: t.otherCosts.toString(),
        totalPayable: t.totalPayable.toString(),
        paid: t.paid.toString(),
        debt: t.debt.toString(),
      },
    }
  }

  /**
   * Vòng 6 (KV-032): gợi ý khi tìm hàng lúc lập phiếu nhập — tồn ở chi nhánh (theo đơn vị của hàng đó) và giá nhập
   * gần nhất (đơn giá trên phiếu đã nhập gần nhất của đúng đơn vị đó ở chi nhánh).
   */
  async productHints(a: AuthContext, productIds: string[]) {
    const ids = [...new Set(productIds)].slice(0, 50)
    if (!ids.length) return { items: [] }
    const prods = await this.pool.query<{ id: string; base: string; conv: string }>(
      `SELECT id, COALESCE(master_unit_id, id) AS base, conversion_value::text AS conv FROM products WHERE id = ANY($1)`,
      [ids],
    )
    const bases = [...new Set(prods.rows.map((x) => x.base))]
    const stock = await StockQuery.onHand(this.pool, { branchId: a.branchId!, productIds: bases })
    const onHand = new Map<string, ReturnType<typeof toD>>()
    for (const r of stock)
      onHand.set(r.productId, (onHand.get(r.productId) ?? toD(0)).plus(r.onHand.toString()))
    const last = await this.pool.query<{ product_id: string; price: string }>(
      `SELECT DISTINCT ON (l.product_id) l.product_id, l.unit_price::text AS price
         FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.id = l.receipt_id
        WHERE l.product_id = ANY($1) AND r.branch_id = $2 AND r.status = 'COMPLETED'
        ORDER BY l.product_id, r.txn_time DESC, r.id DESC`,
      [ids, a.branchId],
    )
    const lastBy = new Map(last.rows.map((x) => [x.product_id, x.price]))
    return {
      items: prods.rows.map((x) => ({
        productId: x.id,
        onHand: (onHand.get(x.base) ?? toD(0)).div(x.conv).toDecimalPlaces(4).toString(),
        lastPrice: lastBy.has(x.id) ? toD(lastBy.get(x.id)!).toString() : null,
      })),
    }
  }

  async list(
    a: AuthContext,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      supplierId?: string
      /** Vòng 6 (KV-034): lọc người tạo, người nhập, số hóa đơn đầu vào. */
      createdBy?: string
      receivedBy?: string
      supplierInvoiceNo?: string
      cursor?: string
      limit?: number
    },
  ) {
    const limit = Math.min(q.limit ?? 50, 200)
    const where = `FROM purchase_receipts r JOIN warehouses w ON w.id = r.warehouse_id
       LEFT JOIN suppliers s ON s.id = r.supplier_id LEFT JOIN users u ON u.id = r.created_by
       WHERE r.branch_id = $1
         AND ($2::date IS NULL OR (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $2)
         AND ($3::date IS NULL OR (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $3)
         AND ($4::text IS NULL OR r.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['r.code', 's.name', 's.code', 'r.supplier_invoice_no'], '$5')}
              OR EXISTS (SELECT 1 FROM purchase_receipt_lines l JOIN products p ON p.id = l.product_id
                         WHERE l.receipt_id = r.id AND ${productMatchSql('p', '$5')}))
         AND ($6::uuid[] IS NULL OR r.supplier_id = ANY($6))
         AND ($7::uuid[] IS NULL OR r.created_by = ANY($7))${ownDocSql(a, ['r.created_by', 'r.received_by'])}
         AND ($8::uuid[] IS NULL OR r.received_by = ANY($8))
         AND ($9::text IS NULL OR r.supplier_invoice_no ILIKE '%' || $9 || '%')`
    const params = [
      a.branchId,
      q.from ?? null,
      q.to ?? null,
      q.status || null,
      q.q || null,
      idList(q.supplierId),
      idList(q.createdBy),
      idList(q.receivedBy),
      q.supplierInvoiceNo?.trim() || null,
    ]
    const r = await this.pool.query(
      `SELECT r.id, r.code, r.status, r.txn_time, r.version_no, r.warehouse_id, w.name AS warehouse_name, r.supplier_id,
         s.code AS supplier_code, s.name AS supplier_name, r.total_goods::text, r.discount::text, r.total_payable::text,
         r.paid::text, r.debt::text, r.created_by, u.display_name AS created_by_name, r.note, r.supplier_invoice_no
       ${where}
         AND ($10::text IS NULL OR (r.txn_time, r.id) < (split_part($10, '|', 1)::timestamptz, split_part($10, '|', 2)::uuid))
       ORDER BY r.txn_time DESC, r.id DESC LIMIT $11`,
      [...params, q.cursor ?? null, limit + 1],
    )
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    // Trang đầu: tổng số phiếu + dòng tổng (chỉ phiếu đã nhập).
    const head = q.cursor
      ? null
      : (
          await this.pool.query(
            `SELECT COUNT(*)::int AS n,
               COALESCE(SUM(r.total_goods) FILTER (WHERE r.status = 'COMPLETED'), 0)::text AS goods,
               COALESCE(SUM(r.discount) FILTER (WHERE r.status = 'COMPLETED'), 0)::text AS discount,
               COALESCE(SUM(r.total_payable) FILTER (WHERE r.status = 'COMPLETED'), 0)::text AS payable,
               COALESCE(SUM(r.paid) FILTER (WHERE r.status = 'COMPLETED'), 0)::text AS paid,
               COALESCE(SUM(r.debt) FILTER (WHERE r.status = 'COMPLETED'), 0)::text AS debt
             ${where}`,
            params,
          )
        ).rows[0]
    return {
      items: rows.map((x) => ({
        id: x.id,
        code: x.code,
        status: x.status,
        txnTime: (x.txn_time as Date).toISOString(),
        versionNo: x.version_no,
        warehouseId: x.warehouse_id,
        warehouseName: x.warehouse_name,
        supplier: x.supplier_id ? { id: x.supplier_id, code: x.supplier_code, name: x.supplier_name } : null,
        totalGoods: s(x.total_goods),
        discount: s(x.discount),
        totalPayable: s(x.total_payable),
        paid: s(x.paid),
        debt: s(x.debt),
        createdByName: x.created_by_name,
        note: x.note,
        supplierInvoiceNo: (x.supplier_invoice_no as string) ?? null,
      })),
      nextCursor:
        r.rows.length > limit && last ? `${(last.txn_time as Date).toISOString()}|${last.id}` : null,
      ...(head
        ? {
            total: head.n as number,
            sums: {
              totalGoods: head.goods as string,
              discount: head.discount as string,
              totalPayable: head.payable as string,
              paid: head.paid as string,
              debt: head.debt as string,
            },
          }
        : {}),
    }
  }

  async get(a: AuthContext, id: string) {
    const x = await this.row(id)
    if (x.branch_id !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    assertOwnBackDoc(a, [x.created_by as string, x.received_by as string], 'phiếu nhập hàng')
    const showCost = a.permissions.has('cost.view')
    const sup = x.supplier_id
      ? await PartnerDirectory.get(this.pool, 'SUPPLIER', x.supplier_id as string)
      : null
    const lines = await this.pool.query(
      `SELECT l.*, l.qty::text AS q, l.base_qty::text AS bq, l.conversion_value::text AS conv, l.unit_price::text AS up,
         l.line_amount::text AS la, l.line_discount::text AS ld, l.line_discount_ratio::text AS ldr,
         l.allocated_discount::text AS ad, l.allocated_cost::text AS ac, l.stock_value::text AS sv, l.unit_cost_in::text AS uc,
         p.code AS product_code, p.full_name AS product_name, p.unit_name, p.is_serial_tracked
       FROM purchase_receipt_lines l JOIN products p ON p.id = l.product_id WHERE l.receipt_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const costs = await this.pool.query(
      `SELECT c.cost_type_id, t.code, t.name, c.value::text AS v, c.value_ratio::text AS vr, c.is_supplier_expense, c.refundable
       FROM purchase_receipt_costs c JOIN purchase_cost_types t ON t.id = c.cost_type_id WHERE c.receipt_id = $1 ORDER BY t.sort_order`,
      [id],
    )
    const w = (await this.pool.query(`SELECT name FROM warehouses WHERE id = $1`, [x.warehouse_id])).rows[0]
    const by = (
      await this.pool.query(`SELECT id, display_name FROM users WHERE id = ANY($1::uuid[])`, [
        [x.created_by, x.received_by, x.cancelled_by].filter(Boolean),
      ])
    ).rows
    const name = (uid: unknown) => by.find((u) => u.id === uid)?.display_name ?? null
    const payments =
      x.status === 'DRAFT' ? [] : await CashQuery.docVouchers(this.pool, { docType: 'PN', docId: id })
    return {
      id,
      code: x.code,
      versionNo: x.version_no as number,
      status: x.status,
      /** S21: gửi lại trong header If-Match khi lưu phiếu tạm để báo khi người khác vừa sửa. */
      updatedAt: (x.updated_at as Date).toISOString(),
      txnTime: (x.txn_time as Date).toISOString(),
      branchId: x.branch_id,
      warehouseId: x.warehouse_id as string,
      warehouseName: (w?.name as string) ?? null,
      supplier: sup ? { id: sup.id, code: sup.code, name: sup.name } : null,
      note: (x.note as string) ?? null,
      receivedBy: (x.received_by as string) ?? null,
      receivedByName: name(x.received_by),
      supplierInvoiceNo: (x.supplier_invoice_no as string) ?? null,
      /** CR-065: phiếu đặt hàng nhập mà phiếu này giao cho. */
      purchaseOrder: x.purchase_order_id
        ? ((
            await this.pool.query<{ id: string; code: string }>(
              `SELECT id, code FROM purchase_orders WHERE id = $1`,
              [x.purchase_order_id],
            )
          ).rows[0] ?? null)
        : null,
      createdBy: x.created_by as string,
      createdByName: name(x.created_by),
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelledByName: name(x.cancelled_by),
      cancelReason: (x.cancel_reason as string) ?? null,
      discountRatio: s(x.discount_ratio),
      paidFundId: (x.paid_fund_id as string) ?? null,
      paidMethod: (x.paid_method as string) ?? null,
      totals: {
        totalGoods: s(x.total_goods)!,
        discount: s(x.discount)!,
        supplierCosts: s(x.supplier_costs)!,
        otherCosts: s(x.other_costs)!,
        totalPayable: s(x.total_payable)!,
        paid: s(x.paid)!,
        debt: s(x.debt)!,
      },
      lines: lines.rows.map((l) => ({
        id: l.id as string,
        lineNo: l.line_no as number,
        productId: l.product_id as string,
        productCode: l.product_code as string,
        productName: l.product_name as string,
        unitName: l.unit_name as string,
        conversionValue: s(l.conv)!,
        qty: s(l.q)!,
        baseQty: s(l.bq)!,
        unitPrice: s(l.up)!,
        lineAmount: s(l.la)!,
        lineDiscount: s(l.ld)!,
        lineDiscountRatio: s(l.ldr),
        allocatedDiscount: s(l.ad)!,
        allocatedCost: s(l.ac)!,
        note: (l.note as string) ?? null,
        isSerialTracked: l.is_serial_tracked === true,
        serials: (l.serials as string[] | null) ?? null,
        ...(showCost ? { stockValue: s(l.sv)!, unitCostIn: s(l.uc)! } : {}),
      })),
      costs: costs.rows.map((c) => ({
        costTypeId: c.cost_type_id as string,
        code: c.code as string,
        name: c.name as string,
        value: s(c.v)!,
        valueRatio: s(c.vr),
        isSupplierExpense: c.is_supplier_expense as boolean,
        refundable: c.refundable as boolean,
      })),
      payments: payments.map((v) => ({
        id: v.id,
        code: v.code,
        direction: v.direction,
        fundId: v.fundId,
        method: v.method,
        amount: v.amount.toString(),
        txnTime: v.txnTime.toISOString(),
        status: v.status,
        isReversal: !!v.reversesVoucherId,
      })),
    }
  }

  async versions(a: AuthContext, id: string) {
    const x = await this.row(id)
    if (x.branch_id !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    const r = await this.pool.query(
      `SELECT v.version_no, v.replaced_at, u.display_name, v.snapshot->'receipt'->>'total_payable' AS total_payable,
         v.snapshot->'receipt'->>'txn_time' AS txn_time, jsonb_array_length(v.snapshot->'lines') AS line_count
       FROM purchase_receipt_versions v LEFT JOIN users u ON u.id = v.replaced_by WHERE v.receipt_id = $1 ORDER BY v.version_no DESC`,
      [id],
    )
    return {
      current: x.version_no as number,
      items: r.rows.map((v) => ({
        versionNo: v.version_no as number,
        txnTime: v.txn_time as string,
        replacedAt: (v.replaced_at as Date).toISOString(),
        replacedByName: (v.display_name as string) ?? null,
        totalPayable: s(v.total_payable)!,
        lineCount: v.line_count as number,
      })),
    }
  }

  /** Cập nhật giá bán ngay trên phiếu nhập (05 C4a): bảng giá chung hoặc bảng khác. */
  async updateSalePrices(
    a: AuthContext,
    id: string,
    items: { productId: string; priceBookId?: string | null; price: string }[],
  ) {
    this.need(a, 'catalog.price_book.update')
    const x = await this.row(id)
    this.own(a, x)
    const byBook = new Map<string, { productId: string; price: string }[]>()
    for (const it of items) {
      const k = it.priceBookId ?? GENERAL_PRICE_BOOK
      byBook.set(k, [...(byBook.get(k) ?? []), { productId: it.productId, price: it.price }])
    }
    let changed = 0
    await withTx(this.pool, async (tx) => {
      for (const [book, list] of byBook) changed += await this.priceBooks.setItems(tx, a, book, list)
    })
    this.updater.kick()
    return { changed }
  }

  /** Đọc dòng hàng từ Excel (cột: Mã hàng, Số lượng, Đơn giá, Giảm giá) — chỉ trả về, không lưu. */
  async importLines(a: AuthContext, buf: Buffer) {
    assertXlsxSafe(buf)
    const wb = new ExcelJS.Workbook()
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer)
    } catch {
      throw new DomainError('VALIDATION_FAILED', 'File không đọc được (cần .xlsx)')
    }
    const ws = wb.worksheets[0]
    if (!ws) throw new DomainError('VALIDATION_FAILED', 'File không có trang tính')
    const head = (ws.getRow(1).values as unknown[]).map((v) =>
      String(v ?? '')
        .trim()
        .toLowerCase(),
    )
    const col = (...names: string[]) => head.findIndex((h) => names.includes(h))
    const cCode = col('mã hàng', 'ma hang', 'mã')
    const cQty = col('số lượng', 'so luong', 'sl')
    const cPrice = col('đơn giá', 'don gia', 'giá nhập', 'gia nhap')
    const cDisc = col('giảm giá', 'giam gia')
    if (cCode < 0 || cQty < 0)
      throw new DomainError('VALIDATION_FAILED', 'Thiếu cột "Mã hàng" hoặc "Số lượng"')
    const num = sheetNumber // CR-044: ô số giữ phần lẻ, ô chữ đọc kiểu "1.234,5"
    const errors: { row: number; message: string }[] = []
    const lines: {
      productId: string
      code: string
      name: string
      unitName: string
      qty: string
      unitPrice: string
      lineDiscount: string | null
    }[] = []
    for (let i = 2; i <= ws.rowCount; i++) {
      const r = ws.getRow(i)
      const code = String(r.getCell(cCode).value ?? '').trim()
      if (!code) continue
      const p = await CatalogQuery.lookup(this.pool, code, a.branchId!)
      const q = num(r.getCell(cQty).value)
      if (!p) errors.push({ row: i, message: `Không có mã hàng ${code}` })
      else if (!q || !/^\d+(\.\d{1,4})?$/.test(q) || !toD(q).gt(0))
        errors.push({ row: i, message: 'Số lượng không hợp lệ' })
      else
        lines.push({
          productId: p.id,
          code: p.code,
          name: p.fullName,
          unitName: p.unitName,
          qty: q,
          unitPrice: (cPrice >= 0 ? num(r.getCell(cPrice).value) : null) ?? '0',
          lineDiscount: cDisc >= 0 ? num(r.getCell(cDisc).value) : null,
        })
    }
    if (errors.length)
      throw new DomainError('VALIDATION_FAILED', `File có ${errors.length} dòng lỗi`, { errors })
    return { lines }
  }
}
