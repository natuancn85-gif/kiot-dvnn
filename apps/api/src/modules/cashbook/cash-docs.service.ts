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
import { type AuthContext, POSTING_ENGINE, SettingsService } from '../platform'
import { FundsService } from './funds.service'
import {
  type AllocationInput,
  type AllocationMode,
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
}

/** related_doc_type của phiếu chi gửi / phiếu thu nhận trong chuyển tiền giữa chi nhánh (CR-041). */
export const BRANCH_TRANSFER_DOC = 'FUND_BRANCH_TRANSFER'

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
      const p = await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, branchId)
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
      relatedDocType: b.relatedDocType ?? null,
      relatedDocId: b.relatedDocId ?? null,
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
  private async debtLimit(doc: CashDoc): Promise<Warning[]> {
    if (doc.partnerType !== 'CUSTOMER' || !doc.partnerId || debtSign(doc) !== 1) return []
    const c = await CustomerQuery.checkDebtLimit(this.pool, doc.partnerId, doc.amount)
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
    this.needAny(a, 'cashbook.voucher.update', ...this.payKeys(old.partnerType, 'pay_update'))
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
    return this.engine.replace(HANDLERS[doc.docType], oldId, doc, this.meta(a, clientUuid))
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
    await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, a.branchId!)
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
    await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, a.branchId!)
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
        `SELECT branch_id, partner_type${docType === 'PT' || docType === 'PC' ? ', related_doc_type, fund_id' : ''} FROM ${TABLE_OF[docType]} WHERE id = $1`,
        [id],
      )
    ).rows[0]
    if (!row) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu')
    if (!internal && row.related_doc_type === BRANCH_TRANSFER_DOC)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Phiếu thuộc chuyển tiền chi nhánh — hủy ở mục "Chuyển tiền chi nhánh" của Sổ quỹ',
      )
    if (docType === 'PT' || docType === 'PC')
      this.needAny(a, 'cashbook.voucher.cancel', ...this.payKeys(row.partner_type, 'pay_cancel'))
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
    return this.engine.cancel(docType, id, {
      clientUuid,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers: true,
      deviceId: a.deviceId,
    })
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
    await PartnerDirectory.requireForDocument(this.pool, b.partnerType, b.partnerId, a.branchId!)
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
