/**
 * Trả hàng / đổi hàng (S13, 04 C3): trả theo hóa đơn (chỉ ở chi nhánh đã bán — QĐ-09, trong số ngày cho phép), trả nhanh,
 * đổi hàng (F7) = phiếu trả + hóa đơn mới trong 1 giao dịch (postMany). Tiền hoàn theo `computeRefund` (domain-core):
 * theo net_unit_price, thuế chia theo tỷ lệ dòng gốc, lần trả cuối dồn số dư từng cột.
 */
import { createHash } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, type PaymentMethod, type PermissionKey } from '@kiot/contracts'
import {
  D,
  type Decimal,
  allocate,
  applyPromotions,
  computeRefund,
  money,
  qty,
  splitTax,
  toD,
  unitCost,
} from '@kiot/domain-core'
import {
  CashQuery,
  type PostResult,
  type PostingEngine,
  type Warning,
  serialsOfDoc,
} from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../db.provider'
import { FundsService } from '../cashbook'
import { CatalogQuery, serialsForLines } from '../catalog'
import { CustomerQuery } from '../partners'
import { PromotionQuery } from '../promotions'
import {
  NotificationService,
  assertOwnDoc,
  type AuthContext,
  POSTING_ENGINE,
  SettingsService,
  idList,
  seesOtherStaff,
  textMatchSql,
} from '../platform'
import { invoiceHandler } from './invoice.handler'
import { type InvoiceInput, InvoicesService } from './invoices.service'
import { SalesAlerts } from './sales-alerts'
import { ShiftsService } from './shifts.service'
import { type ReturnDoc, type ReturnLine, maxCashRefund, returnHandler } from './return.handler'

export interface ReturnLineInput {
  /** Trả theo hóa đơn: dòng hóa đơn gốc. Trả nhanh: bỏ trống, điền productId + unitPrice. */
  invoiceLineId?: string | null
  productId?: string | null
  qty: string
  /** Trả nhanh: giá trả nhập tay. */
  unitPrice?: string | null
  note?: string | null
  /** CR-035: serial khách trả. Trả theo hóa đơn mà bỏ trống, trả hết phần còn lại của dòng → tự lấy serial đã bán. */
  serials?: string[] | null
}
export interface RefundInput {
  method: PaymentMethod
  amount: string
  fundId?: string | null
}
export interface ReturnInput {
  invoiceId?: string | null
  warehouseId?: string | null
  /** Chỉ trả nhanh (trả theo hóa đơn lấy khách của hóa đơn). */
  customerId?: string | null
  lines: ReturnLineInput[]
  returnFee?: string | null
  discount?: string | null
  /** Hoàn thu khác của hóa đơn gốc (loại có cờ hoàn). */
  surcharges?: { surchargeTypeId: string; amount: string }[]
  /** Tiền hoàn khách. Trống = hoàn đủ bằng tiền mặt. Khách có hồ sơ: phần chưa hoàn → ghi có. */
  refunds?: RefundInput[]
  /** Đổi hàng (F7): hàng mua mới — hóa đơn lập cùng giao dịch, chênh lệch thu thêm / hoàn. */
  exchange?:
    | (Omit<InvoiceInput, 'customerId' | 'warehouseId' | 'payments'> & {
        payments?: InvoiceInput['payments']
      })
    | null
  note?: string | null
}

const detId = (key: string, i: number | string) => {
  const h = createHash('sha256').update(`${key}:${i}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const s = (v: Decimal | string) => toD(v).toString()
const nn = (v?: string | null) => (v === undefined || v === null || v === '' ? null : v)

interface InvoiceRow {
  id: string
  code: string
  branch_id: string
  status: string
  txn_time: Date
  customer_id: string | null
  warehouse_id: string
  tax_mode: 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'
}
interface InvoiceLineRow {
  id: string
  line_no: number
  product_id: string
  base_product_id: string
  conversion_value: string
  qty: string
  qty_returned: string
  gross_amount: string
  pre_tax_amount: string
  vat_amount: string
  net_unit_price: string
  vat_rate: string
  unit_cost: string
  refunded_gross: string
  refunded_pre_tax: string
  refunded_vat: string
  refunded_points: string
  points_earned: string
  code: string
  name: string
  unit_name: string
  type: string
  allow_fraction_qty: boolean
  category_id: string | null
  promotion_id: string | null
  unit_price: string
  line_amount: string
  line_discount: string
}

@Injectable()
export class ReturnsService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly settings: SettingsService,
    private readonly funds: FundsService,
    private readonly invoices: InvoicesService,
    private readonly shifts: ShiftsService,
    private readonly alerts: SalesAlerts,
    private readonly notify: NotificationService,
  ) {}

  onModuleInit(): void {
    this.engine.register(returnHandler)
  }

  private need(a: AuthContext, ...keys: PermissionKey[]) {
    const missing = keys.filter((k) => !a.permissions.has(k))
    if (missing.length)
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
  }

  private async invoice(id: string) {
    const r = await this.pool.query<InvoiceRow>(
      `SELECT id, code, branch_id, status, txn_time, customer_id, warehouse_id, tax_mode FROM invoices WHERE id = $1`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy hóa đơn')
    return r.rows[0]
  }

  private async invoiceLines(id: string) {
    return (
      await this.pool.query<InvoiceLineRow>(
        `SELECT l.id, l.line_no, l.product_id, l.base_product_id, l.conversion_value::text, l.qty::text, l.qty_returned::text,
           l.gross_amount::text, l.pre_tax_amount::text, l.vat_amount::text, l.net_unit_price::text, l.vat_rate::text,
           l.unit_cost::text, l.refunded_gross::text, l.refunded_pre_tax::text, l.refunded_vat::text, l.refunded_points::text, l.points_earned::text,
           p.code, p.full_name AS name, p.unit_name, p.type, p.allow_fraction_qty, p.category_id,
           l.promotion_id, l.unit_price::text, l.line_amount::text, l.line_discount::text
         FROM invoice_lines l JOIN products p ON p.id = l.product_id WHERE l.invoice_id = $1 ORDER BY l.line_no`,
        [id],
      )
    ).rows
  }

  /**
   * CR-057: hóa đơn đã được trả / hoàn tới đâu (chỉ tính phiếu trả còn hiệu lực).
   * - `surchargeRefunded`: thu khác đã hoàn theo loại → lần trả sau chỉ hoàn phần còn lại.
   * - `nonMoney`: phần hóa đơn trả bằng voucher / điểm — không phải tiền, không bao giờ hoàn ra tiền hay ghi có.
   * - `priorValue`: giá trị các phiếu trả trước (hàng trả + thu khác hoàn − giảm trừ).
   */
  private async refundState(invoiceId: string) {
    const sur = await this.pool.query<{ surcharge_type_id: string; amount: string }>(
      `SELECT s.surcharge_type_id, SUM(s.amount)::text AS amount FROM sales_return_surcharges s
       JOIN sales_returns r ON r.id = s.sales_return_id
       WHERE r.invoice_id = $1 AND r.status = 'COMPLETED' GROUP BY s.surcharge_type_id`,
      [invoiceId],
    )
    const m = await this.pool.query<{ total: string; non_money: string; prior: string }>(
      `SELECT i.total::text,
         COALESCE((SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = i.id AND method IN ('VOUCHER','POINTS','COUPON')), 0)::text AS non_money,
         COALESCE((SELECT SUM(total_return + surcharge_refund - discount) FROM sales_returns
                   WHERE invoice_id = i.id AND status = 'COMPLETED'), 0)::text AS prior
       FROM invoices i WHERE i.id = $1`,
      [invoiceId],
    )
    return {
      surchargeRefunded: new Map(sur.rows.map((x) => [x.surcharge_type_id, toD(x.amount)])),
      total: toD(m.rows[0]?.total ?? '0'),
      nonMoney: toD(m.rows[0]?.non_money ?? '0'),
      priorValue: toD(m.rows[0]?.prior ?? '0'),
    }
  }

  /** Quá số ngày cho phép trả (thiết lập return_days, return_overdue_rule): cảnh báo hoặc chặn. */
  private async periodCheck(inv: InvoiceRow): Promise<Warning[]> {
    const days = await this.settings.get<number>('return_days')
    const r = await this.pool.query<{ age: number }>(
      `SELECT ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($1::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS age`,
      [inv.txn_time],
    )
    const age = r.rows[0]!.age
    if (age <= days) return []
    const msg = `Hóa đơn ${inv.code} đã bán ${age} ngày (cho phép trả trong ${days} ngày)`
    if ((await this.settings.get<string>('return_overdue_rule')) === 'BLOCK')
      throw new DomainError('RETURN_PERIOD_EXPIRED', msg, { age, days })
    return [{ code: 'RETURN_PERIOD_EXPIRED', message: msg }]
  }

  /** Hóa đơn + SL còn trả được từng dòng + tiền hoàn nếu trả hết (màn hình trả hàng). */
  async returnable(a: AuthContext, invoiceId: string) {
    const inv = await this.invoice(invoiceId)
    if (inv.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Chỉ trả hàng tại chi nhánh đã bán (QĐ-09)')
    const lines = await this.invoiceLines(invoiceId)
    // CR-035: serial đã bán ở từng dòng, chưa trả lại — máy bán cho chọn khi trả một phần.
    const sold = await this.pool.query<{ line_id: string; serial: string }>(
      `SELECT d.line_id, p.serial FROM doc_line_serials d
       JOIN product_serials p ON p.product_id = d.product_id AND p.serial = d.serial AND p.status = 'SOLD'
       WHERE d.doc_type = 'HD' AND d.doc_id = $1 AND d.reversed_at IS NULL ORDER BY d.created_at, p.serial`,
      [invoiceId],
    )
    const sur = await this.pool.query(
      `SELECT s.surcharge_type_id, t.name, s.amount::text, s.refundable FROM invoice_surcharges s
       JOIN surcharge_types t ON t.id = s.surcharge_type_id WHERE s.invoice_id = $1`,
      [invoiceId],
    )
    const state = await this.refundState(invoiceId)
    let warnings: Warning[] = []
    try {
      warnings = await this.periodCheck(inv)
    } catch (e) {
      warnings = [{ code: 'RETURN_PERIOD_EXPIRED', message: (e as Error).message }]
    }
    const cust = inv.customer_id
      ? (
          await this.pool.query(`SELECT id, code, name, phone FROM customers WHERE id = $1`, [
            inv.customer_id,
          ])
        ).rows[0]
      : null
    return {
      invoice: {
        id: inv.id,
        code: inv.code,
        status: inv.status,
        txnTime: inv.txn_time.toISOString(),
        customer: cust
          ? {
              id: cust.id as string,
              code: cust.code as string,
              name: cust.name as string,
              phone: (cust.phone as string) ?? null,
            }
          : null,
        taxMode: inv.tax_mode,
      },
      lines: lines.map((l) => {
        const rem = toD(l.qty).minus(l.qty_returned)
        return {
          invoiceLineId: l.id,
          lineNo: l.line_no,
          productId: l.product_id,
          code: l.code,
          name: l.name,
          unitName: l.unit_name,
          qty: s(l.qty),
          qtyReturned: s(l.qty_returned),
          remaining: s(rem),
          netUnitPrice: s(l.net_unit_price),
          refundIfAll: s(toD(l.gross_amount).minus(l.refunded_gross)),
          soldSerials: sold.rows.filter((x) => x.line_id === l.id).map((x) => x.serial),
        }
      }),
      // CR-057: số còn hoàn được = đã thu − đã hoàn ở các phiếu trả trước.
      surcharges: sur.rows.map((r) => {
        const left = D.max(
          toD(r.amount as string).minus(state.surchargeRefunded.get(r.surcharge_type_id as string) ?? 0),
          0,
        )
        return {
          surchargeTypeId: r.surcharge_type_id as string,
          name: r.name as string,
          amount: s(left),
          refundable: (r.refundable as boolean) && left.gt(0),
        }
      }),
      warnings,
    }
  }

  /** Dựng phiếu trả (không ghi). */
  private async buildDoc(a: AuthContext, key: string, b: ReturnInput, type: ReturnDoc['type']) {
    const branchId = a.branchId!
    if (!b.lines?.length) throw new DomainError('VALIDATION_FAILED', 'Chọn hàng trả')
    const warnings: Warning[] = []
    let inv: InvoiceRow | null = null
    let invLines: InvoiceLineRow[] = []
    if (b.invoiceId) {
      inv = await this.invoice(b.invoiceId)
      if (inv.branch_id !== branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Chỉ trả hàng tại chi nhánh đã bán (QĐ-09)')
      if (inv.status !== 'COMPLETED')
        throw new DomainError('DOC_STATUS_INVALID', `Hóa đơn ${inv.code} không còn hiệu lực`)
      warnings.push(...(await this.periodCheck(inv)))
      invLines = await this.invoiceLines(inv.id)
    }
    const warehouseId = b.warehouseId ?? inv?.warehouse_id ?? (await this.defaultWarehouse(branchId))
    const wh = await this.pool.query(`SELECT branch_id, status FROM warehouses WHERE id = $1`, [warehouseId])
    if (wh.rows[0]?.branch_id !== branchId || wh.rows[0]?.status !== 'ACTIVE')
      throw new DomainError('VALIDATION_FAILED', 'Kho nhận trả không hợp lệ')
    const customerId = inv ? inv.customer_id : (b.customerId ?? null)
    let customerName: string | null = null
    let customerDebt = new D(0)
    let customerPoints: Decimal | null = null
    if (customerId) {
      const c = await CustomerQuery.getForSale(this.pool, customerId, branchId)
      customerName = c.name
      customerDebt = toD(c.debt)
      customerPoints = toD(c.points)
    }
    const state = inv ? await this.refundState(inv.id) : null
    const taxMode = inv ? inv.tax_mode : await this.taxMode()
    const lines: ReturnLine[] = []
    if (inv) {
      const used = new Map<string, Decimal>()
      for (const [i, x] of b.lines.entries()) {
        const l = invLines.find((y) => y.id === x.invoiceLineId)
        if (!l) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: không thuộc hóa đơn ${inv.code}`)
        const q = qty(x.qty)
        if (!q.gt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng trả phải > 0`)
        if (used.has(l.id)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: trùng dòng hóa đơn`)
        // CR-063: hàng không bán số lượng lẻ thì cũng không trả lẻ (trừ khi trả hết phần còn lại của dòng đã bán lẻ trước đây).
        if (!q.isInteger() && !l.allow_fraction_qty && !q.eq(toD(l.qty).minus(l.qty_returned)))
          throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: ${l.code} không trả số lượng lẻ`)
        used.set(l.id, q)
        const rem = toD(l.qty).minus(l.qty_returned)
        if (q.gt(rem))
          throw new DomainError(
            'RETURN_EXCEEDS_SOLD',
            `${l.code}: chỉ còn trả được ${rem.toString()} ${l.unit_name}`,
            {
              invoiceLineId: l.id,
              remaining: rem.toString(),
            },
          )
        const isFinal = q.eq(rem)
        const r = computeRefund(
          {
            qty: qty(l.qty),
            grossAmount: money(l.gross_amount),
            preTaxAmount: money(l.pre_tax_amount),
            vatAmount: money(l.vat_amount),
            netUnitPrice: unitCost(l.net_unit_price),
            points: l.points_earned, // Gói 3: trả hàng trừ lại điểm đã tích của dòng
          },
          {
            qty: l.qty_returned,
            gross: l.refunded_gross,
            preTax: l.refunded_pre_tax,
            vat: l.refunded_vat,
            points: l.refunded_points,
          },
          q,
          isFinal,
        )
        const lineId = detId(key, `r${i}`)
        const comps = await this.pool.query<{
          id: string
          component_product_id: string
          qty_base: string
          qty_returned: string
          allocated_amount: string
          unit_cost: string
        }>(
          `SELECT id, component_product_id, qty_base::text, qty_returned::text, allocated_amount::text, unit_cost::text
           FROM invoice_line_components WHERE invoice_line_id = $1 ORDER BY id`,
          [l.id],
        )
        const alloc = allocate(
          r.gross,
          comps.rows.map((c) => c.allocated_amount),
        )
        lines.push({
          lineId,
          productId: l.product_id,
          baseProductId: l.base_product_id,
          isService: l.type === 'SERVICE',
          conversionValue: s(l.conversion_value),
          qty: s(q),
          baseQty: s(qty(q.times(l.conversion_value))),
          invoiceLineId: l.id,
          unitPrice: s(toD(l.net_unit_price).toDecimalPlaces(4)),
          refundGross: s(r.gross),
          refundPreTax: s(r.preTax),
          refundVat: s(r.vat),
          vatRate: s(l.vat_rate),
          isFinal,
          points: s(r.points),
          unitCost: s(l.unit_cost),
          expectQtyReturned: s(l.qty_returned),
          components: comps.rows.map((c, j) => ({
            componentId: detId(key, `r${i}:${j}`),
            invoiceLineComponentId: c.id,
            productId: c.component_product_id,
            // Trả hết phần còn lại → đúng số thành phần còn lại; không thì theo tỷ lệ (12 §6.6 — thành phần đóng băng).
            qtyBase: s(
              isFinal ? toD(c.qty_base).minus(c.qty_returned) : qty(toD(c.qty_base).times(q).div(l.qty)),
            ),
            refundAmount: s(alloc[j]!),
            unitCost: s(c.unit_cost),
            expectQtyReturned: s(c.qty_returned),
          })),
          note: x.note ?? null,
        })
      }
    } else {
      // Trả nhanh: giá trả nhập tay, nhập lại theo giá vốn hiện tại; thuế theo thiết lập hiện hành (giá trả đã gồm thuế).
      // Rà bảo mật vòng 3 (CR-047): trả không theo hóa đơn = rút tiền két không cần chứng từ bán → quyền riêng; giá trả cao
      // hơn giá bán chung cần quyền sửa giá bán (trước đây nhập giá bao nhiêu cũng hoàn bấy nhiêu tiền mặt).
      this.need(a, 'sales.return.without_invoice')
      const products = await CatalogQuery.getProductsForDocument(
        this.pool,
        b.lines.map((x) => x.productId ?? ''),
        branchId,
      )
      const vatDefault = toD(await this.settings.get<number>('vat_default_rate'))
      for (const [i, x] of b.lines.entries()) {
        const p = products.get(x.productId ?? '')!
        if (p.type === 'COMBO')
          throw new DomainError('VALIDATION_FAILED', 'Trả nhanh combo: trả theo hóa đơn')
        const q = qty(x.qty)
        if (!q.gt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng trả phải > 0`)
        if (!q.isInteger() && !p.allowFractionQty)
          throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: ${p.code} không trả số lượng lẻ`)
        const price = toD(nn(x.unitPrice) ?? p.basePrice)
        if (price.isNegative())
          throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: giá trả không được âm`)
        if (price.gt(p.basePrice) && !a.isOwner && !a.permissions.has('sales.price.edit'))
          throw new DomainError(
            'PERMISSION_DENIED',
            `Dòng ${i + 1}: giá trả ${price.toString()} cao hơn giá bán ${toD(p.basePrice).toString()} — cần quyền sửa giá bán`,
          )
        const gross = money(q.times(price))
        const rate = taxMode === 'NONE' ? toD(0) : p.vatRateSale !== null ? toD(p.vatRateSale) : vatDefault
        const t = splitTax(gross, rate, taxMode === 'NONE' ? 'NONE' : 'INCLUSIVE')
        lines.push({
          lineId: detId(key, `r${i}`),
          productId: p.id,
          baseProductId: p.baseProductId,
          isService: p.type === 'SERVICE',
          conversionValue: s(p.conversionValue),
          qty: s(q),
          baseQty: s(qty(q.times(p.conversionValue))),
          invoiceLineId: null,
          unitPrice: s(price),
          refundGross: s(t.gross),
          refundPreTax: s(t.preTax),
          refundVat: s(t.vat),
          vatRate: s(rate),
          isFinal: false,
          points: '0',
          unitCost: null,
          expectQtyReturned: null,
          components: [],
          note: x.note ?? null,
        })
      }
    }
    // CR-035: serial trả lại (thiết lập chi nhánh).
    const serialOn = await this.settings.get<boolean>('serial_tracking_enabled', branchId)
    if (serialOn) {
      const ps = await CatalogQuery.getProductsForDocument(
        this.pool,
        lines.map((l) => l.productId),
        branchId,
      )
      for (const [i, l] of lines.entries()) {
        let given = b.lines[i]?.serials ?? null
        if (!given?.length && l.invoiceLineId && ps.get(l.productId)?.isSerialTracked) {
          // Serial đã bán trên dòng hóa đơn, chưa trả: trả đúng hết số đó thì tự điền.
          const r = await this.pool.query<{ serial: string }>(
            `SELECT d.serial FROM doc_line_serials d JOIN product_serials p ON p.product_id = d.product_id AND p.serial = d.serial
             WHERE d.doc_type = 'HD' AND d.line_id = $1 AND d.reversed_at IS NULL AND p.status = 'SOLD'`,
            [l.invoiceLineId],
          )
          if (r.rows.length && toD(l.baseQty).eq(r.rows.length)) given = r.rows.map((x) => x.serial)
        }
        const [xs] = serialsForLines(true, [
          { product: ps.get(l.productId)!, baseQty: toD(l.baseQty), serials: given },
        ])
        if (xs) l.serials = xs
      }
    }
    // Thu khác hoàn lại: chỉ loại có cờ hoàn của hóa đơn gốc, không quá số đã thu.
    let surchargeRefund = new D(0)
    const surcharges: ReturnDoc['surcharges'] = []
    if ((b.surcharges ?? []).length) {
      if (!inv) throw new DomainError('VALIDATION_FAILED', 'Trả nhanh không hoàn thu khác')
      const orig = await this.pool.query<{ surcharge_type_id: string; amount: string; refundable: boolean }>(
        `SELECT surcharge_type_id, amount::text, refundable FROM invoice_surcharges WHERE invoice_id = $1`,
        [inv.id],
      )
      for (const x of b.surcharges ?? []) {
        const o = orig.rows.find((r) => r.surcharge_type_id === x.surchargeTypeId)
        if (!o || !o.refundable) throw new DomainError('VALIDATION_FAILED', 'Thu khác này không được hoàn')
        const amt = money(x.amount)
        // CR-057: trừ phần đã hoàn ở các phiếu trả trước — không hoàn 1 khoản thu khác nhiều lần.
        const refunded = state?.surchargeRefunded.get(x.surchargeTypeId) ?? new D(0)
        const already = surcharges
          .filter((y) => y.surchargeTypeId === x.surchargeTypeId)
          .reduce((t, y) => t.plus(y.amount), new D(0))
        if (amt.isNegative() || amt.plus(already).plus(refunded).gt(o.amount))
          throw new DomainError(
            'VALIDATION_FAILED',
            refunded.gt(0)
              ? `Hoàn thu khác vượt số còn hoàn được (đã thu ${toD(o.amount).toString()}, đã hoàn ${refunded.toString()} ở phiếu trả trước)`
              : 'Hoàn thu khác vượt số đã thu',
          )
        if (amt.gt(0)) {
          surcharges.push({ surchargeTypeId: x.surchargeTypeId, amount: s(amt) })
          surchargeRefund = surchargeRefund.plus(amt)
        }
      }
    }
    const totalReturn = lines.reduce((t, l) => t.plus(l.refundGross), new D(0))
    const fee = money(nn(b.returnFee) ?? 0)
    let discount = money(nn(b.discount) ?? 0)
    if (fee.isNegative() || discount.isNegative())
      throw new DomainError('VALIDATION_FAILED', 'Phí trả / giảm trừ không được âm')
    // CR-063: trả món chính mà giữ quà tặng → trừ tiền quà (theo giá bán lúc mua) vào tiền hoàn; trả kèm quà thì không trừ.
    if (inv) {
      const cut = D.min(await this.giftCut(invLines, lines), D.max(totalReturn.minus(discount), 0))
      if (cut.gt(0)) {
        discount = money(discount.plus(cut))
        warnings.push({
          code: 'GIFT_NOT_RETURNED',
          message: `Hóa đơn ${inv.code} có hàng tặng kèm món trả lại — khách không trả quà nên trừ ${cut.toString()} đ tiền quà (trả kèm quà thì không trừ)`,
        })
      }
    }
    // CR-057: phần hóa đơn trả bằng voucher / điểm không phải tiền → không hoàn ra tiền, không ghi có cho khách.
    // Tổng giá trị các phiếu trả của hóa đơn không vượt (tổng hóa đơn − phần voucher / điểm); phần vượt đưa vào giảm trừ.
    if (state?.nonMoney.gt(0)) {
      const cap = D.max(state.total.minus(state.nonMoney).minus(state.priorValue), 0)
      const value = totalReturn.plus(surchargeRefund).minus(discount)
      if (value.gt(cap)) {
        const cut = money(value.minus(cap))
        discount = money(discount.plus(cut))
        warnings.push({
          code: 'NON_CASH_NOT_REFUNDED',
          message: `Hóa đơn ${inv!.code} có ${state.nonMoney.toString()} đ trả bằng voucher / điểm — phần này không hoàn tiền (đã trừ ${cut.toString()} đ)`,
        })
      }
    }
    // CR-058 (R3): khách đã tiêu số điểm tích từ hàng trả lại → điểm sẽ âm; không chặn trả hàng, nhưng báo người lập phiếu.
    const pointsBack = lines.reduce<Decimal>((t, l) => t.plus(l.points ?? 0), new D(0))
    if (customerPoints && pointsBack.gt(customerPoints))
      warnings.push({
        code: 'POINTS_NEGATIVE',
        message: `Phiếu trả trừ ${pointsBack.toString()} điểm nhưng khách chỉ còn ${customerPoints.toString()} điểm — điểm của khách sẽ âm, trừ dần vào lần tích sau`,
      })
    if (surchargeRefund.gt(0))
      warnings.push({
        code: 'SURCHARGE_REFUNDED',
        message: `Phiếu trả này hoàn ${surchargeRefund.toString()} đ thu khác — hệ thống báo cho Chủ cửa hàng`,
      })
    const payable = money(totalReturn.minus(discount).minus(fee).plus(surchargeRefund))
    return {
      doc: {
        id: key,
        branchId,
        warehouseId,
        type,
        invoiceId: inv?.id ?? null,
        customerId,
        customerName,
        receivedBy: a.userId,
        taxMode,
        lines,
        surcharges,
        totals: {
          totalReturn: s(totalReturn),
          returnFee: s(fee),
          discount: s(discount),
          surchargeRefund: s(surchargeRefund),
          payable: s(payable),
          paid: '0',
        },
        payments: [],
        note: b.note ?? null,
        clientUuid: key,
        createdBy: a.userId,
        source: a.deviceId ? 'pos' : 'web',
        blockOverdraft: (await this.settings.get<boolean>('block_cash_overdraft')) === true,
        debtFirst: true,
      } as ReturnDoc,
      warnings,
      customerDebt,
      invoiceCode: inv?.code ?? null,
    }
  }

  /**
   * CR-063: tiền quà tặng phải trừ ở phiếu trả này. Tính lại quà được hưởng trên số hàng CÒN GIỮ (theo đúng chương trình của
   * các dòng tặng trên hóa đơn) trước và sau phiếu này; quà giữ vượt mức được hưởng tăng thêm bao nhiêu thì trừ bấy nhiêu
   * (theo giá bán của quà lúc mua) — các phiếu trả trước không bị tính lại.
   */
  private async giftCut(invLines: InvoiceLineRow[], returning: ReturnLine[]): Promise<Decimal> {
    const isGift = (l: InvoiceLineRow) =>
      !!l.promotion_id && toD(l.line_amount).gt(0) && toD(l.line_discount).gte(l.line_amount)
    const gifts = invLines.filter(isGift)
    if (!gifts.length) return new D(0)
    const promos = (
      await PromotionQuery.byIds(this.pool, [...new Set(gifts.map((g) => g.promotion_id!))])
    ).map((p) => ({ ...p, status: 'ACTIVE' as const }))
    if (!promos.length) return new D(0)
    const now = new Map<string, Decimal>()
    for (const r of returning) if (r.invoiceLineId) now.set(r.invoiceLineId, toD(r.qty))
    const excessValue = (withThis: boolean): Decimal => {
      const left = (l: InvoiceLineRow) =>
        toD(l.qty)
          .minus(l.qty_returned)
          .minus(withThis ? (now.get(l.id) ?? 0) : 0)
      const res = applyPromotions(
        invLines
          .filter((l) => !isGift(l) && left(l).gt(0))
          .map((l) => ({
            productId: l.product_id,
            categoryId: l.category_id ?? '',
            qty: left(l),
            unitPrice: l.unit_price,
          })),
        promos,
        { manualDocDiscount: false },
      )
      const entitled = new Map<string, Decimal>()
      for (const g of res.gifts)
        entitled.set(g.productId, (entitled.get(g.productId) ?? new D(0)).plus(g.qty))
      let value = new D(0)
      for (const pid of new Set(gifts.map((g) => g.product_id))) {
        let over = gifts
          .filter((g) => g.product_id === pid)
          .reduce((t, g) => t.plus(left(g)), new D(0))
          .minus(entitled.get(pid) ?? 0)
        for (const g of gifts) {
          if (g.product_id !== pid || !over.gt(0)) continue
          const n = D.min(over, D.max(left(g), 0))
          value = value.plus(money(n.times(g.unit_price)))
          over = over.minus(n)
        }
      }
      return value
    }
    return D.max(excessValue(true).minus(excessValue(false)), 0)
  }

  private async defaultWarehouse(branchId: string): Promise<string> {
    const r = await this.pool.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`,
      [branchId],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Chi nhánh chưa có kho mặc định')
    return r.rows[0].id
  }

  private async taxMode(): Promise<'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'> {
    if (!(await this.settings.get<boolean>('vat_enabled'))) return 'NONE'
    if ((await this.settings.get<string>('vat_method')) === 'DIRECT') return 'NONE'
    return (await this.settings.get<boolean>('price_includes_vat')) ? 'INCLUSIVE' : 'EXCLUSIVE'
  }

  private async payments(a: AuthContext, list: RefundInput[]) {
    const cashFund = await this.funds.cashFund(this.pool, a.branchId!)
    const out: ReturnDoc['payments'] = []
    for (const p of list) {
      const amt = money(p.amount)
      if (!amt.gt(0)) continue
      if (!['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'].includes(p.method))
        throw new DomainError('VALIDATION_FAILED', `Phương thức ${p.method} chưa dùng ở GĐ1`)
      let fundId = cashFund
      if (p.method !== 'CASH') {
        if (!p.fundId) throw new DomainError('VALIDATION_FAILED', `Chọn tài khoản cho ${p.method}`)
        fundId = (await this.funds.assertUsable(this.pool, p.fundId, a.branchId!, a)).id
      }
      const same = out.find((x) => x.method === p.method && x.fundId === fundId)
      if (same) same.amount = s(toD(same.amount).plus(amt))
      else out.push({ method: p.method, fundId, amount: s(amt) })
    }
    return out
  }

  /** Tính thử (không ghi): tiền hoàn từng dòng + tổng; đổi hàng → kèm số hóa đơn mới + chênh lệch. */
  async quote(a: AuthContext, b: ReturnInput) {
    const { doc, warnings, customerDebt } = await this.buildDoc(
      a,
      '00000000-0000-4000-8000-000000000000',
      b,
      b.exchange ? 'EXCHANGE' : b.invoiceId ? 'BY_INVOICE' : 'QUICK',
    )
    const ex = b.exchange
      ? (
          await this.invoices.quote(a, {
            ...b.exchange,
            customerId: doc.customerId,
            warehouseId: doc.warehouseId,
            payments: [{ method: 'CASH', amount: '0' }],
          })
        ).quote
      : null
    return {
      lines: doc.lines.map((l) => ({
        invoiceLineId: l.invoiceLineId,
        productId: l.productId,
        qty: l.qty,
        refundGross: l.refundGross,
        refundPreTax: l.refundPreTax,
        refundVat: l.refundVat,
        isFinal: l.isFinal,
      })),
      totals: doc.totals,
      /** CR-057: tiền tối đa được chi ra cho khách (khách còn nợ → trừ nợ trước). */
      maxCashRefund: s(this.maxCash(doc, customerDebt, ex ? D.min(doc.totals.payable, ex.payable) : 0)),
      exchange: ex,
      /** > 0: khách trả thêm; < 0: hoàn khách. */
      difference: ex ? s(toD(ex.payable).minus(doc.totals.payable)) : null,
      warnings,
    }
  }

  async create(a: AuthContext, key: string, b: ReturnInput): Promise<PostResult> {
    this.need(a, 'sales.return.create')
    const done = await this.pool.query<{ response: PostResult | null }>(
      `SELECT response FROM processed_client_events WHERE client_uuid = $1 AND status = 'DONE'`,
      [key],
    )
    if (done.rows[0]?.response) return done.rows[0].response
    const type: ReturnDoc['type'] = b.exchange ? 'EXCHANGE' : b.invoiceId ? 'BY_INVOICE' : 'QUICK'
    const { doc, warnings, customerDebt, invoiceCode } = await this.buildDoc(a, key, b, type)
    const payable = toD(doc.totals.payable)
    const alert = async (r: PostResult) => {
      if (toD(doc.totals.surchargeRefund).gt(0))
        await this.alerts.surchargeRefund(a.userId, doc.branchId, {
          code: r.code,
          returnId: r.docId,
          invoiceCode,
          amount: doc.totals.surchargeRefund,
          customerName: doc.customerName,
        })
    }
    const meta = {
      clientUuid: key,
      actorId: a.userId,
      branchId: a.branchId!,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
      source: (a.deviceId ? 'pos' : 'web') as 'pos' | 'web',
      requireShift: await this.shifts.isRequired(a),
    }
    if (!b.exchange) {
      // CR-057: không gửi `refunds` → hoàn tiền mặt tới mức được chi (khách còn nợ: trừ nợ trước). Gửi mảng (kể cả rỗng) =
      // người lập tự chọn số hoàn; phần chưa hoàn ghi có cho khách.
      const refunds = Array.isArray(b.refunds)
        ? b.refunds
        : [{ method: 'CASH' as const, amount: s(this.maxCash(doc, customerDebt, 0)) }]
      doc.payments = await this.payments(a, refunds)
      doc.totals.paid = s(doc.payments.reduce((t, p) => t.plus(p.amount), new D(0)))
      this.assertCash(doc, customerDebt)
      const r = await this.engine.post(returnHandler, doc, meta)
      await alert(r)
      await this.alert(a, doc, r)
      return warnings.length ? { ...r, warnings: [...r.warnings, ...warnings] } : r
    }
    // Đổi hàng: tiền hàng trả bù trừ tiền hàng mới bằng 1 cặp phiếu chi / thu tiền mặt cùng số (cùng quỹ tiền mặt, triệt tiêu);
    // phần chênh: khách trả thêm (thanh toán của hóa đơn mới) hoặc hoàn khách (phiếu chi của phiếu trả).
    this.need(a, 'sales.invoice.create')
    const invKey = detId(key, 'exchange')
    const exQuote = (
      await this.invoices.quote(a, {
        ...b.exchange,
        customerId: doc.customerId,
        warehouseId: doc.warehouseId,
        payments: [{ method: 'CASH', amount: '1' }],
      })
    ).quote
    const y = toD(exQuote.payable)
    const offset = D.min(payable, y)
    const extraPay = (b.exchange.payments ?? []).filter((p) => toD(p.amount).gt(0))
    doc.exchangeOffset = s(offset)
    const refunds = b.refunds?.length
      ? b.refunds
      : payable.gt(y)
        ? [{ method: 'CASH' as const, amount: s(this.maxCash(doc, customerDebt, offset)) }]
        : []
    doc.payments = await this.payments(a, [
      ...(offset.gt(0) ? [{ method: 'CASH' as const, amount: s(offset) }] : []),
      ...refunds,
    ])
    doc.totals.paid = s(doc.payments.reduce((t, p) => t.plus(p.amount), new D(0)))
    const sale = await this.invoices.buildSaleDoc(a, invKey, {
      ...b.exchange,
      customerId: doc.customerId,
      warehouseId: doc.warehouseId,
      payments: [
        ...(offset.gt(0) ? [{ method: 'CASH' as const, amount: s(offset) }] : []),
        ...(y.gt(payable)
          ? extraPay.length
            ? extraPay
            : [{ method: 'CASH' as const, amount: s(y.minus(payable)) }]
          : []),
      ],
    })
    sale.doc.exchangeReturnId = key
    sale.doc.note = sale.doc.note ?? `Đổi hàng`
    this.assertCash(doc, customerDebt)
    const r = await this.engine.postMany(
      [
        { handler: returnHandler as never, doc },
        { handler: invoiceHandler as never, doc: sale.doc },
      ],
      meta,
    )
    await alert(r)
    await this.alerts.discount(a.userId, sale.doc, { code: r.related?.[0]?.code ?? r.code, docId: invKey })
    await this.alert(a, doc, r)
    const all = [...warnings, ...sale.warn]
    return all.length ? { ...r, warnings: [...r.warnings, ...all] } : r
  }

  /** CR-057: tiền tối đa được chi ra — khách đang nợ thì tiền trả hàng trừ nợ trước, còn dư mới chi. */
  private maxCash(doc: ReturnDoc, customerDebt: Decimal, offset: Decimal | string | number): Decimal {
    return maxCashRefund(doc.totals.payable, offset, doc.customerId ? customerDebt : 0)
  }

  /** Chặn sớm với câu dễ hiểu (bộ ghi sổ kiểm lại sau khi khóa số dư khách). */
  private assertCash(doc: ReturnDoc, customerDebt: Decimal) {
    const max = this.maxCash(doc, customerDebt, doc.exchangeOffset ?? 0)
    const out = toD(doc.totals.paid).minus(doc.exchangeOffset ?? 0)
    if (out.gt(max))
      throw new DomainError(
        'VALIDATION_FAILED',
        `Khách đang nợ ${customerDebt.toString()} đ — tiền trả hàng trừ nợ trước, chỉ được chi ra tối đa ${max.toString()} đ`,
      )
  }

  /**
   * CR-054 (chủ dự án 05/12/2026): bán xong tự lập phiếu trả để lấy tiền hoàn là cách thay cho hủy hóa đơn (kho tăng trên sổ, kiểm
   * kho mới thấy thiếu) → mỗi phiếu trả do người khác Chủ cửa hàng lập đều báo Chủ cửa hàng (hết khi Chủ cửa hàng xem).
   */
  private async alert(a: AuthContext, doc: ReturnDoc, r: { docId: string; code: string }): Promise<void> {
    if (a.isOwner) return
    await this.notify
      .ownerAlert(this.pool, {
        kind: 'RETURN',
        branchId: doc.branchId,
        actorId: a.userId,
        docType: 'TH',
        docId: r.docId,
        code: r.code,
        summary: `${doc.invoiceId ? 'theo hóa đơn' : 'KHÔNG theo hóa đơn'}, tiền hàng trả ${toD(doc.totals.totalReturn).toString()}đ`,
      })
      .catch(() => undefined)
  }

  /** Hủy phiếu trả (QĐ-11 = B): nhập lại → trừ kho lại (chặn nếu tồn không đủ), đảo công nợ / phiếu chi tại lúc hủy. */
  async cancel(a: AuthContext, key: string, id: string, reason: string, cancelLinkedVouchers = true) {
    this.need(a, 'sales.return.cancel')
    const r = await this.pool.query(
      `SELECT branch_id, status, created_by, received_by FROM sales_returns WHERE id = $1`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu trả')
    if (r.rows[0].branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu trả thuộc chi nhánh khác')
    assertOwnDoc(a, [r.rows[0].created_by, r.rows[0].received_by], 'phiếu trả')
    return this.engine.cancel('TH', id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
  }

  async list(
    a: AuthContext,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      invoiceId?: string
      /** H10 (KV-060 / KV-045): lọc khách, loại trả, người tạo, người nhận trả. */
      customerId?: string
      type?: string
      createdBy?: string
      receivedBy?: string
      /** Lọc nhiều điều kiện: kênh bán của hóa đơn gốc (1 hoặc nhiều id cách dấu phẩy). */
      saleChannelId?: string
      cursor?: string
      limit?: number
    },
  ) {
    const limit = Math.min(q.limit ?? 50, 200)
    const r = await this.pool.query(
      `SELECT r.id, r.code, r.status, r.type, r.txn_time, r.invoice_id, i.code AS invoice_code, r.customer_id, c.name AS customer_name,
         r.total_return::text, r.return_fee::text, r.discount::text, r.surcharge_refund::text, r.refund_amount::text, r.debt_change::text,
         r.exchange_invoice_id, x.code AS exchange_code, uc.display_name AS created_by_name, ur.display_name AS received_by_name
       FROM sales_returns r LEFT JOIN invoices i ON i.id = r.invoice_id LEFT JOIN customers c ON c.id = r.customer_id
       LEFT JOIN invoices x ON x.id = r.exchange_invoice_id
       LEFT JOIN users uc ON uc.id = r.created_by LEFT JOIN users ur ON ur.id = r.received_by
       WHERE r.branch_id = $1
         AND ($2::date IS NULL OR (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $2)
         AND ($3::date IS NULL OR (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $3)
         AND ($4::text IS NULL OR r.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['r.code', 'i.code', 'c.name'], '$5')})
         AND ($6::uuid IS NULL OR r.invoice_id = $6)
         AND ($7::text IS NULL OR (r.txn_time, r.id) < (split_part($7, '|', 1)::timestamptz, split_part($7, '|', 2)::uuid))
         AND ($9::uuid IS NULL OR r.customer_id = $9)
         AND ($10::text IS NULL OR r.type = ANY(string_to_array($10, ',')))
         AND ($11::uuid[] IS NULL OR r.created_by = ANY($11))
         AND ($12::uuid[] IS NULL OR r.received_by = ANY($12))
         AND ($13::uuid[] IS NULL OR i.sale_channel_id = ANY($13))
         AND ($14::uuid IS NULL OR r.created_by = $14 OR r.received_by = $14)
       ORDER BY r.txn_time DESC, r.id DESC LIMIT $8`,
      [
        a.branchId,
        q.from ?? null,
        q.to ?? null,
        q.status || null,
        q.q || null,
        q.invoiceId ?? null,
        q.cursor ?? null,
        limit + 1,
        q.customerId ?? null,
        q.type || null,
        idList(q.createdBy),
        idList(q.receivedBy),
        idList(q.saleChannelId),
        seesOtherStaff(a) ? null : a.userId, // CR-050: chỉ phiếu của mình
      ],
    )
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    return {
      items: rows.map((x) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        type: x.type as string,
        txnTime: (x.txn_time as Date).toISOString(),
        invoice: x.invoice_id ? { id: x.invoice_id as string, code: x.invoice_code as string } : null,
        customer: x.customer_id ? { id: x.customer_id as string, name: x.customer_name as string } : null,
        totalReturn: s(x.total_return),
        returnFee: s(x.return_fee),
        discount: s(x.discount),
        /** Cần trả khách = tiền hàng trả − giảm giá − phí trả + hoàn thu khác (cùng công thức lúc lập). */
        payable: s(toD(x.total_return).minus(x.discount).minus(x.return_fee).plus(x.surcharge_refund)),
        refundAmount: s(x.refund_amount),
        debtChange: s(x.debt_change),
        createdByName: (x.created_by_name as string) ?? null,
        receivedByName: (x.received_by_name as string) ?? null,
        exchangeInvoice: x.exchange_invoice_id
          ? { id: x.exchange_invoice_id as string, code: x.exchange_code as string }
          : null,
      })),
      nextCursor:
        r.rows.length > limit && last ? `${(last.txn_time as Date).toISOString()}|${last.id}` : null,
    }
  }

  async get(a: AuthContext, id: string) {
    const r = await this.pool.query(
      `SELECT r.*, i.code AS invoice_code, c.name AS customer_name, c.code AS customer_code, x.code AS exchange_code,
         uc.display_name AS created_by_name, ur.display_name AS received_by_name
       FROM sales_returns r LEFT JOIN invoices i ON i.id = r.invoice_id LEFT JOIN customers c ON c.id = r.customer_id
       LEFT JOIN invoices x ON x.id = r.exchange_invoice_id
       LEFT JOIN users uc ON uc.id = r.created_by LEFT JOIN users ur ON ur.id = r.received_by WHERE r.id = $1`,
      [id],
    )
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu trả')
    if (x.branch_id !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu trả thuộc chi nhánh khác')
    const lines = await this.pool.query(
      `SELECT l.*, p.code AS pcode, p.full_name, p.unit_name FROM sales_return_lines l JOIN products p ON p.id = l.product_id
       WHERE l.sales_return_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const vouchers = await CashQuery.docVouchers(this.pool, { docType: 'TH', docId: id })
    const serials = await serialsOfDoc(this.pool, 'TH', id)
    const showCost = a.permissions.has('cost.view')
    return {
      id,
      code: x.code as string,
      status: x.status as string,
      type: x.type as string,
      txnTime: (x.txn_time as Date).toISOString(),
      warehouseId: x.warehouse_id as string,
      invoice: x.invoice_id ? { id: x.invoice_id as string, code: x.invoice_code as string } : null,
      customer: x.customer_id
        ? { id: x.customer_id as string, code: x.customer_code as string, name: x.customer_name as string }
        : null,
      exchangeInvoice: x.exchange_invoice_id
        ? { id: x.exchange_invoice_id as string, code: x.exchange_code as string }
        : null,
      branchId: x.branch_id as string,
      createdByName: (x.created_by_name as string) ?? null,
      receivedByName: (x.received_by_name as string) ?? null,
      taxMode: x.tax_mode as string,
      note: (x.note as string) ?? null,
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: (x.cancel_reason as string) ?? null,
      totals: {
        totalReturn: s(x.total_return),
        returnFee: s(x.return_fee),
        discount: s(x.discount),
        surchargeRefund: s(x.surcharge_refund),
        refundAmount: s(x.refund_amount),
        debtChange: s(x.debt_change),
      },
      lines: lines.rows.map((l) => ({
        id: l.id as string,
        lineNo: l.line_no as number,
        invoiceLineId: (l.invoice_line_id as string) ?? null,
        productId: l.product_id as string,
        productCode: l.pcode as string,
        productName: l.full_name as string,
        unitName: l.unit_name as string,
        qty: s(l.qty),
        unitPrice: s(l.unit_price),
        refundGross: s(l.refund_gross),
        refundPreTax: s(l.refund_pre_tax),
        refundVat: s(l.refund_vat),
        isFinal: l.is_final_for_line as boolean,
        serials: serials.get(l.id as string) ?? null,
        ...(showCost ? { unitCost: s(l.unit_cost) } : {}),
      })),
      vouchers: vouchers.map((v) => ({
        id: v.id,
        code: v.code,
        method: v.method,
        amount: v.amount.toString(),
        txnTime: v.txnTime.toISOString(),
        isReversal: !!v.reversesVoucherId,
      })),
    }
  }
}
