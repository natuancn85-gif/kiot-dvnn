/**
 * Lệnh chứng từ sổ quỹ (S08): phiếu thu/chi tay, chuyển quỹ, thanh toán công nợ (phiếu thu/chi kèm phân bổ — hợp đồng mục 8),
 * chiết khấu thanh toán, điều chỉnh công nợ. Mọi ghi sổ đi qua POSTING_ENGINE; hủy = ghi đảo tại ngày hủy (QĐ-11).
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, type PermissionKey } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import {
  type PostResult,
  type PostingEngine,
  PartnerQuery,
  type Warning,
  allocateOldestFirst,
} from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../db.provider'
import { CustomerQuery, PartnerDirectory } from '../partners'
import {
  type AuthContext,
  NotificationService,
  POSTING_ENGINE,
  SettingsService,
  assertOwnBackDoc,
} from '../platform'
import { FundsService } from './funds.service'
import {
  type AllocationInput,
  type AllocationMode,
  BRANCH_TRANSFER_DOC,
  type CashDoc,
  type CashMethod,
  type CashPartnerType,
  type DebtAdjustmentDoc,
  type PaymentDiscountDoc,
  cashDocHandler,
  debtSign,
  debtAdjustmentHandler,
  paymentDiscountHandler,
} from './handlers'

export interface CashDocInput {
  docType: 'PT' | 'PC'
  fundId: string
  voucherTypeId: string
  method?: CashMethod
  amount: string
  partnerType?: CashPartnerType | null
  partnerId?: string | null
  payerPayeeName?: string | null
  businessResult?: boolean
  note?: string | null
  allocationMode?: AllocationMode
  allocations?: AllocationInput[]
  /** Chứng từ gốc của phiếu (vd. 'PAYSLIP' — chi lương từ module Nhân viên, CR-038). Không nhận từ API sổ quỹ. */
  relatedDocType?: string | null
  relatedDocId?: string | null
  /** Chỉ BranchTransfersService truyền (CR-056) — không nhận từ API sổ quỹ. */
  branchTransfer?: CashDoc['branchTransfer']
}

export { BRANCH_TRANSFER_DOC }

const HANDLERS = { PT: cashDocHandler('PT'), PC: cashDocHandler('PC') }
const TABLE_OF: Record<string, string> = {
  PT: 'cash_docs',
  PC: 'cash_docs',
  CKTT: 'payment_discounts',
  DCN: 'debt_adjustments',
}

@Injectable()
export class CashDocsService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly funds: FundsService,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
  ) {}

  onModuleInit(): void {
    this.engine
      .register(HANDLERS.PT)
      .register(HANDLERS.PC)
      .register(paymentDiscountHandler)
      .register(debtAdjustmentHandler)
  }

  private need(a: AuthContext, ...keys: PermissionKey[]) {
    const missing = keys.filter((k) => !a.permissions.has(k))
    if (missing.length)
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
  }

  /** CR-050: có 1 trong các quyền (vd. phiếu thu nợ khách: quyền Sổ quỹ HOẶC quyền Thanh toán của Khách hàng). */
  private needAny(a: AuthContext, ...keys: PermissionKey[]) {
    if (!keys.some((k) => a.permissions.has(k)))
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', {
        missing: keys,
      })
  }

  /**
   * CR-056 — quyền sửa / hủy phiếu thu chi tách theo loại phiếu:
   * - Phiếu CÓ tính công nợ (khách / NCC, có phân bổ): quyền Thanh toán · Cập nhật / Hủy của khách / NCC, HOẶC quyền Sổ quỹ.
   *   Dùng quyền Sổ quỹ mà không có quyền Thanh toán → vẫn làm được nhưng trả `true` để báo động cho Chủ cửa hàng.
   * - Phiếu KHÔNG tính công nợ (phiếu sổ quỹ thuần, kể cả có ghi tên khách): chỉ quyền Sổ quỹ — quyền công nợ không đủ.
   */
  private needVoucher(
    a: AuthContext,
    action: 'update' | 'cancel',
    partnerType: unknown,
    allocationMode: unknown,
  ): boolean {
    const book = `cashbook.voucher.${action}` as PermissionKey
    const debt =
      (partnerType === 'CUSTOMER' || partnerType === 'SUPPLIER') &&
      !!allocationMode &&
      allocationMode !== 'NONE'
    if (!debt) {
      this.need(a, book)
      return false
    }
    const pay = this.payKeys(partnerType, action === 'update' ? 'pay_update' : 'pay_cancel')
    this.needAny(a, book, ...pay)
    return !a.isOwner && !pay.some((k) => a.permissions.has(k))
  }

  /** Báo động: phiếu công nợ bị sửa / hủy bằng quyền Sổ quỹ (người làm không có quyền Thanh toán nợ) → Chủ cửa hàng xem ngay. */
  private async alertDebtVoucher(
    a: AuthContext,
    action: 'update' | 'cancel',
    d: { code: string; oldAmount: string; newAmount?: string; partnerName: string | null; reason?: string },
  ) {
    const owners = (
      await this.pool.query<{ id: string }>(
        `SELECT id FROM users WHERE is_owner AND deleted_at IS NULL AND status = 'ACTIVE'`,
      )
    ).rows.map((x) => x.id)
    const by = (
      await this.pool.query<{ display_name: string | null }>(`SELECT display_name FROM users WHERE id = $1`, [
        a.userId,
      ])
    ).rows[0]?.display_name
    await this.notify
      .send(this.pool, {
        template: 'cashbook.debt_voucher_changed',
        branchId: a.branchId!,
        userIds: owners,
        data: { action, by: by ?? null, ...d },
      })
      .catch(() => 0)
  }

  /** Phiếu thu / chi gắn khách hoặc NCC = phiếu thanh toán nợ (KiotViet: Khách hàng · Thanh toán · Cập nhật / Hủy). */
  private payKeys(partnerType: unknown, action: 'pay_update' | 'pay_cancel'): PermissionKey[] {
    if (partnerType === 'CUSTOMER') return [`partners.customer.debt.${action}`]
    if (partnerType === 'SUPPLIER') return [`partners.supplier.debt.${action}`]
    return []
  }

  private async buildCashDoc(a: AuthContext, clientUuid: string, b: CashDocInput): Promise<CashDoc> {
    const branchId = a.branchId!
    this.need(a, b.docType === 'PT' ? 'cashbook.receipt.create' : 'cashbook.payment.create')
    const fund = await this.funds.assertUsable(this.pool, b.fundId, branchId, a)
    const type = await this.funds.voucherType(b.voucherTypeId)
    if (type.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', `Loại ${type.name} đã ngừng`)
    if (type.direction !== (b.docType === 'PT' ? 'IN' : 'OUT'))
      throw new DomainError(
        'VALIDATION_FAILED',
        `"${type.name}" là loại ${type.direction === 'IN' ? 'thu' : 'chi'}`,
      )
    const mode = b.allocationMode ?? 'NONE'
    let payer = b.payerPayeeName ?? null
    if (b.partnerType === 'CUSTOMER' || b.partnerType === 'SUPPLIER') {
      if (!b.partnerId) throw new DomainError('VALIDATION_FAILED', 'Chọn đối tác')
      const p = await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, branchId, {
        allowInactive: true,
      })
      payer ??= p.name
      if (mode !== 'NONE') {
        const t = b.partnerType === 'SUPPLIER' ? 'supplier' : 'customer'
        this.need(a, `partners.${t}.debt.pay` as PermissionKey)
      }
    } else if (mode !== 'NONE')
      throw new DomainError(
        'VALIDATION_FAILED',
        'Chỉ phân bổ công nợ khi đối tượng là khách hàng / nhà cung cấp',
      )
    return {
      id: clientUuid, // id chứng từ = Idempotency-Key → gửi lại cùng khóa cho cùng nội dung (12 §2.3)
      docType: b.docType,
      branchId,
      fundId: fund.id,
      fundIsCash: fund.type === 'CASH',
      voucherTypeId: type.id,
      method: b.method ?? (fund.type === 'CASH' ? 'CASH' : fund.type === 'BANK' ? 'BANK_TRANSFER' : 'WALLET'),
      amount: b.amount,
      partnerType: b.partnerType ?? null,
      partnerId: b.partnerId ?? null,
      payerPayeeName: payer,
      businessResult: b.businessResult ?? type.defaultBusinessResult,
      allocationMode: mode,
      allocations: b.allocations ?? [],
      blockOverdraft: await this.settings.get<boolean>('block_cash_overdraft'),
      blockDebtLimit: (await this.settings.get<string>('debt_limit_mode')) === 'BLOCK',
      relatedDocType: b.relatedDocType ?? null,
      relatedDocId: b.relatedDocId ?? null,
      branchTransfer: b.branchTransfer ?? null,
      note: b.note ?? null,
      clientUuid,
      createdBy: a.userId,
      source: 'web',
    }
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

  /** Phiếu làm khách nợ thêm (phiếu chi trả tiền cho khách, có tính công nợ) → kiểm hạn mức nợ (06): chặn / cảnh báo theo thiết lập. */
  private async debtLimit(
    doc: CashDoc,
    old?: {
      docType: 'PT' | 'PC'
      partnerType: string | null
      partnerId: string | null
      amount: string
      allocationMode: string
    },
  ): Promise<Warning[]> {
    if (doc.partnerType !== 'CUSTOMER' || !doc.partnerId || debtSign(doc) !== 1) return []
    // Sửa phiếu (CR-056): phiếu cũ sẽ được ghi đảo → chỉ xét phần nợ TĂNG THÊM so với phiếu cũ của cùng khách.
    let extra = toD(doc.amount)
    if (old && old.partnerType === 'CUSTOMER' && old.partnerId === doc.partnerId)
      extra = extra.minus(
        toD(old.amount).times(
          debtSign({
            docType: old.docType,
            partnerType: 'CUSTOMER',
            allocationMode: old.allocationMode as AllocationMode,
          }),
        ),
      )
    if (!extra.gt(0)) return []
    const c = await CustomerQuery.checkDebtLimit(this.pool, doc.partnerId, extra.toString())
    if (!c.exceeded) return []
    if ((await this.settings.get<string>('debt_limit_mode')) === 'BLOCK')
      throw new DomainError('DEBT_LIMIT_EXCEEDED', c.reason ?? 'Vượt hạn mức nợ', {
        debtAfter: c.debtAfter.toString(),
      })
    return [{ code: 'DEBT_LIMIT_EXCEEDED', message: c.reason ?? 'Vượt hạn mức nợ' }]
  }

  async postCash(a: AuthContext, clientUuid: string, b: CashDocInput): Promise<PostResult> {
    const doc = await this.buildCashDoc(a, clientUuid, b)
    const warn = await this.debtLimit(doc)
    const r = await this.engine.post(HANDLERS[doc.docType], doc, this.meta(a, clientUuid))
    return warn.length ? { ...r, warnings: [...r.warnings, ...warn] } : r
  }

  /** Sửa phiếu thu/chi đã ghi = hủy + lập lại (mã .01). */
  async replaceCash(a: AuthContext, clientUuid: string, oldId: string, b: CashDocInput): Promise<PostResult> {
    const old = await this.get(oldId)
    assertOwnBackDoc(a, [old.createdBy], 'phiếu thu chi') // CR-059
    const alert = this.needVoucher(a, 'update', old.partnerType, old.allocationMode)
    if (old.branchId !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    await this.funds.assertVisible(this.pool, old.fundId, a)
    if (old.docType !== b.docType)
      throw new DomainError('VALIDATION_FAILED', 'Không đổi phiếu thu thành phiếu chi')
    if (old.relatedDocType === 'FUND_TRANSFER')
      throw new DomainError('VALIDATION_FAILED', 'Phiếu chuyển quỹ: hủy rồi lập phiếu mới')
    if (old.relatedDocType === 'PAYSLIP')
      throw new DomainError('VALIDATION_FAILED', 'Phiếu chi lương: hủy rồi thanh toán lại ở Bảng lương')
    if (old.relatedDocType === BRANCH_TRANSFER_DOC)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Phiếu chuyển tiền chi nhánh: hủy ở mục "Chuyển tiền chi nhánh"',
      )
    const doc = await this.buildCashDoc(a, clientUuid, b)
    // CR-056: phiếu cũ có tính công nợ mà bản sửa gỡ phần công nợ đó (đổi sang "không tính nợ" / đổi đối tác) → cần quyền
    // Thanh toán · Cập nhật của khách / NCC; quyền sửa phiếu sổ quỹ không đủ để xóa một lần thu / trả nợ.
    const oldSign = debtSign({
      docType: old.docType,
      partnerType: old.partnerType as CashPartnerType | null,
      allocationMode: old.allocationMode as AllocationMode,
    })
    if (oldSign !== 0 && (debtSign(doc) === 0 || doc.partnerId !== old.partnerId))
      this.need(a, ...this.payKeys(old.partnerType, 'pay_update'))
    // CR-058 (CB1): chỉ có quyền Thanh toán nợ (không có quyền sửa phiếu Sổ quỹ) → bản sửa phải vẫn là phiếu công nợ của
    // cùng loại đối tác; không dùng quyền công nợ để biến phiếu thành loại nằm ngoài phạm vi quyền đó.
    if (
      !a.isOwner &&
      !a.permissions.has('cashbook.voucher.update') &&
      (debtSign(doc) === 0 || doc.partnerType !== old.partnerType)
    )
      throw new DomainError(
        'PERMISSION_DENIED',
        'Bạn chỉ có quyền sửa phiếu thanh toán nợ — không đổi phiếu sang loại khác được',
      )
    const warn = await this.debtLimit(doc, old)
    const r = await this.engine.replace(HANDLERS[doc.docType], oldId, doc, this.meta(a, clientUuid))
    if (alert)
      await this.alertDebtVoucher(a, 'update', {
        code: r.code,
        oldAmount: toD(old.amount).toString(),
        newAmount: toD(doc.amount).toString(),
        partnerName: old.payerPayeeName,
      })
    return warn.length ? { ...r, warnings: [...r.warnings, ...warn] } : r
  }

  /** Chuyển quỹ trong chi nhánh (tiền mặt ↔ ngân hàng / ví): 1 phiếu chi + 1 phiếu thu tự động, cùng hủy. */
  async fundTransfer(
    a: AuthContext,
    clientUuid: string,
    b: { fromFundId: string; toFundId: string; amount: string; note?: string | null },
  ) {
    this.need(a, 'cashbook.payment.create')
    const branchId = a.branchId!
    const from = await this.funds.assertUsable(this.pool, b.fromFundId, branchId, a)
    const to = await this.funds.assertUsable(this.pool, b.toFundId, branchId, a)
    const outType = await this.funds.systemType(this.pool, 'FUND_TRANSFER', 'Chuyển quỹ nội bộ', 'OUT')
    const inType = await this.funds.systemType(this.pool, 'FUND_TRANSFER_IN', 'Nhận chuyển quỹ nội bộ', 'IN')
    const doc: CashDoc = {
      id: clientUuid, // id chứng từ = Idempotency-Key → gửi lại cùng khóa cho cùng nội dung (12 §2.3)
      docType: 'PC',
      branchId,
      fundId: from.id,
      fundIsCash: from.type === 'CASH',
      voucherTypeId: outType,
      method: from.type === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
      amount: b.amount,
      payerPayeeName: `Chuyển sang ${to.name}`,
      businessResult: false,
      allocationMode: 'NONE',
      allocations: [],
      blockOverdraft: await this.settings.get<boolean>('block_cash_overdraft'),
      transfer: { toFundId: to.id, inVoucherTypeId: inType },
      note: b.note ?? `Chuyển quỹ ${from.name} → ${to.name}`,
      clientUuid,
      createdBy: a.userId,
      source: 'web',
    }
    return this.engine.post(HANDLERS.PC, doc, this.meta(a, clientUuid))
  }

  async paymentDiscount(
    a: AuthContext,
    clientUuid: string,
    b: {
      partnerType: 'CUSTOMER' | 'SUPPLIER'
      partnerId: string
      amount: string
      allocationMode?: AllocationMode
      allocations?: AllocationInput[]
      note?: string | null
    },
  ) {
    this.need(
      a,
      b.partnerType === 'SUPPLIER' ? 'partners.supplier.debt.adjust' : 'partners.customer.debt.adjust',
    )
    await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, a.branchId!, {
      allowInactive: true,
    })
    const doc: PaymentDiscountDoc = {
      id: clientUuid, // id chứng từ = Idempotency-Key → gửi lại cùng khóa cho cùng nội dung (12 §2.3)
      branchId: a.branchId!,
      partnerType: b.partnerType,
      partnerId: b.partnerId,
      amount: b.amount,
      allocationMode: b.allocationMode ?? 'AUTO_OLDEST',
      allocations: b.allocations ?? [],
      note: b.note ?? null,
      clientUuid,
      createdBy: a.userId,
      source: 'web',
    }
    return this.engine.post(paymentDiscountHandler, doc, this.meta(a, clientUuid))
  }

  async debtAdjustment(
    a: AuthContext,
    clientUuid: string,
    b: {
      partnerType: 'CUSTOMER' | 'SUPPLIER'
      partnerId: string
      newDebt: string
      debtSince?: string | null
      note?: string | null
    },
  ) {
    this.need(
      a,
      b.partnerType === 'SUPPLIER' ? 'partners.supplier.debt.adjust' : 'partners.customer.debt.adjust',
    )
    await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, a.branchId!, {
      allowInactive: true,
    })
    const doc: DebtAdjustmentDoc = {
      id: clientUuid, // id chứng từ = Idempotency-Key → gửi lại cùng khóa cho cùng nội dung (12 §2.3)
      branchId: a.branchId!,
      partnerType: b.partnerType,
      partnerId: b.partnerId,
      newDebt: b.newDebt,
      ...(b.debtSince ? { debtSince: b.debtSince } : {}),
      note: b.note ?? null,
      clientUuid,
      createdBy: a.userId,
      source: 'web',
    }
    return this.engine.post(debtAdjustmentHandler, doc, this.meta(a, clientUuid))
  }

  /** Hủy phiếu thu/chi, CKTT, DCN: ghi đảo tại ngày hủy; phân bổ của phiếu được gỡ (QĐ-11). */
  async cancel(
    a: AuthContext,
    clientUuid: string,
    docType: 'PT' | 'PC' | 'CKTT' | 'DCN',
    id: string,
    reason: string,
    /** Gọi từ chuyển tiền chi nhánh (CR-041) — được hủy phiếu thuộc phiếu chuyển. */
    internal = false,
  ) {
    const row = (
      await this.pool.query(
        `SELECT branch_id, partner_type${docType === 'PT' || docType === 'PC' ? ', related_doc_type, related_doc_id, fund_id, allocation_mode, code, amount::text AS amt, payer_payee_name, status' : ''} FROM ${TABLE_OF[docType]} WHERE id = $1`,
        [id],
      )
    ).rows[0]
    if (!row) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu')
    if (!internal && row.related_doc_type === BRANCH_TRANSFER_DOC)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Phiếu thuộc chuyển tiền chi nhánh — hủy ở mục "Chuyển tiền chi nhánh" của Sổ quỹ',
      )
    let alert = false
    if (docType === 'PT' || docType === 'PC')
      alert = !internal && this.needVoucher(a, 'cancel', row.partner_type, row.allocation_mode)
    else if (docType === 'DCN')
      // CR-050: hủy phiếu điều chỉnh nợ là quyền riêng (KiotViet: Công nợ · Hủy điều chỉnh).
      this.need(
        a,
        row.partner_type === 'SUPPLIER'
          ? 'partners.supplier.debt.adjust_cancel'
          : 'partners.customer.debt.adjust_cancel',
      )
    else
      this.need(
        a,
        row.partner_type === 'SUPPLIER' ? 'partners.supplier.debt.adjust' : 'partners.customer.debt.adjust',
      )
    if (row.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    if (!internal && row.fund_id) await this.funds.assertVisible(this.pool, row.fund_id as string, a)
    // CR-056: phiếu chuyển quỹ (tiền mặt ↔ ngân hàng / ví) — hủy là rút tiền khỏi quỹ NHẬN, nên phải được dùng cả quỹ nhận
    // (related_doc_id = quỹ nhận), như lúc lập.
    if (!internal && row.related_doc_type === 'FUND_TRANSFER' && row.related_doc_id)
      await this.funds.assertVisible(this.pool, row.related_doc_id as string, a)
    const wasPosted = row.status !== 'CANCELLED'
    const r = await this.engine.cancel(docType, id, {
      clientUuid,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers: true,
      deviceId: a.deviceId,
    })
    if (alert && wasPosted)
      await this.alertDebtVoucher(a, 'cancel', {
        code: row.code as string,
        oldAmount: toD(row.amt as string).toString(),
        partnerName: (row.payer_payee_name as string) ?? null,
        reason,
      })
    return r
  }

  /**
   * Tổng tiền phiếu chưa hủy theo chứng từ gốc (CR-038: số đã trả của phiếu lương). Phiếu hủy ở sổ quỹ tự không tính.
   * Trả Map id chứng từ gốc → tổng (chuỗi).
   */
  async paidByRelated(relatedDocType: string, ids: readonly string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map()
    const r = await this.pool.query<{ id: string; total: string }>(
      `SELECT related_doc_id AS id, SUM(CASE WHEN doc_type = 'PC' THEN amount ELSE -amount END)::text AS total
         FROM cash_docs WHERE related_doc_type = $1 AND related_doc_id = ANY($2::uuid[]) AND status = 'COMPLETED'
        GROUP BY related_doc_id`,
      [relatedDocType, ids],
    )
    return new Map(r.rows.map((x) => [x.id, x.total]))
  }

  async get(id: string) {
    const r = await this.pool.query(
      `SELECT d.*, d.amount::text AS amt, f.name AS fund_name, t.name AS type_name,
         COALESCE((SELECT json_agg(json_build_object('docType', x.target_doc_type, 'docId', x.target_doc_id, 'amount', x.amount::text))
                   FROM cash_doc_allocations x WHERE x.cash_doc_id = d.id), '[]'::json) AS allocations
       FROM cash_docs d JOIN cash_funds f ON f.id = d.fund_id JOIN cash_voucher_types t ON t.id = d.voucher_type_id WHERE d.id = $1`,
      [id],
    )
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu')
    return {
      id: x.id as string,
      code: x.code as string,
      docType: x.doc_type as 'PT' | 'PC',
      branchId: x.branch_id as string,
      status: x.status as string,
      txnTime: (x.txn_time as Date).toISOString(),
      fundId: x.fund_id as string,
      fundName: x.fund_name as string,
      voucherTypeId: x.voucher_type_id as string,
      voucherTypeName: x.type_name as string,
      method: x.method as string,
      amount: x.amt as string,
      partnerType: x.partner_type as string | null,
      partnerId: x.partner_id as string | null,
      payerPayeeName: x.payer_payee_name as string | null,
      businessResult: x.business_result as boolean,
      allocationMode: x.allocation_mode as string,
      allocations: (x.allocations as { docType: string; docId: string; amount: string }[]).map((y) => ({
        ...y,
        amount: toD(y.amount).toString(),
      })),
      note: x.note as string | null,
      relatedDocType: x.related_doc_type as string | null,
      version: x.version as number,
      replacesDocId: x.replaces_doc_id as string | null,
      replacedByDocId: x.replaced_by_doc_id as string | null,
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: x.cancel_reason as string | null,
      createdBy: x.created_by as string,
    }
  }

  /** Xem trước phân bổ "cũ trước" của 1 khoản thanh toán (không ghi gì). */
  async previewAllocation(
    a: AuthContext,
    b: { partnerType: 'CUSTOMER' | 'SUPPLIER'; partnerId: string; amount: string },
  ) {
    this.need(a, b.partnerType === 'SUPPLIER' ? 'partners.supplier.debt.pay' : 'partners.customer.debt.pay')
    await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, a.branchId!, {
      allowInactive: true,
    })
    const open = await PartnerQuery.openDocuments(this.pool, { type: b.partnerType, partnerId: b.partnerId })
    const debits = open
      .filter((d) => d.side === 'DEBIT')
      .map((d) => ({
        docType: d.docType,
        docId: d.docId,
        code: d.code,
        time: d.txnTime,
        remaining: d.remaining,
      }))
    const allocs = allocateOldestFirst(debits, [
      { docType: 'NEW', docId: 'NEW', code: '', time: new Date(), remaining: b.amount },
    ])
    const used = allocs.reduce((s, x) => s.plus(x.amount), toD(0))
    return {
      allocations: allocs.map((x) => {
        const d = debits.find((y) => y.docId === x.debitDocId)!
        return {
          docType: x.debitDocType,
          docId: x.debitDocId,
          code: d.code,
          remainingBefore: d.remaining.toString(),
          amount: x.amount.toString(),
        }
      }),
      unallocated: toD(b.amount).minus(used).toString(),
    }
  }
}
