/**
 * Handler ghi sổ của sổ quỹ (S08): phiếu thu / chi tay (PT, PC), chiết khấu thanh toán (CKTT), điều chỉnh công nợ (DCN).
 * Thanh toán công nợ = phiếu thu/chi kèm phân bổ (hợp đồng mục 8): phân bổ chọn tay → PlanAllocation; phần còn lại
 * bộ ghi sổ tự phân bổ cũ trước. buildLedgerPlan / checkConstraints là hàm thuần.
 */
import { DomainError, type DocSource, type PaymentMethod } from '@kiot/contracts'
import { D, businessDate, money, toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  type PartnerKey,
  PartnerQuery,
  type Violation,
  emptyPlan,
} from '@kiot/posting-engine'

export type CashMethod = 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
export type AllocationMode = 'NONE' | 'AUTO_OLDEST' | 'MANUAL'
export type CashPartnerType = 'CUSTOMER' | 'SUPPLIER' | 'USER' | 'DELIVERY' | 'OTHER'
export interface AllocationInput {
  docType: string
  docId: string
  amount: string
}

interface DocBase {
  /** id sinh trước (phân bổ cần biết id chứng từ). */
  id: string
  branchId: string
  clientUuid: string
  createdBy: string
  source: DocSource
  note?: string | null
}

export interface CashDoc extends DocBase {
  docType: 'PT' | 'PC'
  fundId: string
  fundIsCash: boolean
  voucherTypeId: string
  method: CashMethod
  amount: string
  partnerType?: CashPartnerType | null
  partnerId?: string | null
  payerPayeeName?: string | null
  businessResult: boolean
  allocationMode: AllocationMode
  allocations: AllocationInput[]
  /** Chặn chi vượt tồn quỹ tiền mặt (thiết lập block_cash_overdraft) — đọc trước khi ghi. */
  blockOverdraft: boolean
  /** Thiết lập debt_limit_mode = BLOCK (đọc trước khi ghi) → kiểm hạn mức nợ của khách SAU khi khóa số dư (CR-056). */
  blockDebtLimit?: boolean
  /** Chuyển quỹ: dòng thu vào quỹ nhận (cùng chi nhánh). */
  transfer?: { toFundId: string; inVoucherTypeId: string } | null
  relatedDocType?: string | null
  relatedDocId?: string | null
  /**
   * Chuyển tiền giữa chi nhánh (CR-041, sửa CR-056): dòng `fund_branch_transfers` được ghi CÙNG giao dịch với phiếu
   * (trong `saveDocument`) → không còn cảnh có phiếu chi mà thiếu phiếu chuyển, hay đã thu mà phiếu vẫn "Đang chuyển".
   */
  branchTransfer?:
    | { op: 'SEND'; toBranchId: string; toFundId: string; receiveDocId: string; note: string | null }
    | { op: 'RECEIVE'; transferId: string }
    | null
}

/** related_doc_type của phiếu chi gửi / phiếu thu nhận trong chuyển tiền giữa chi nhánh (CR-041). */
export const BRANCH_TRANSFER_DOC = 'FUND_BRANCH_TRANSFER'

const isDebtPartner = (t?: string | null): t is 'CUSTOMER' | 'SUPPLIER' =>
  t === 'CUSTOMER' || t === 'SUPPLIER'

/** Phiếu này có tính vào công nợ không, và dấu (+ tăng nợ / − giảm nợ). */
export function debtSign(d: Pick<CashDoc, 'docType' | 'partnerType' | 'allocationMode'>): -1 | 0 | 1 {
  if (!isDebtPartner(d.partnerType) || d.allocationMode === 'NONE') return 0
  if (d.partnerType === 'SUPPLIER') return d.docType === 'PC' ? -1 : 1
  return d.docType === 'PT' ? -1 : 1
}

function staticChecks(amount: string, allocations: AllocationInput[], mode: AllocationMode, sign: number) {
  const a = toD(amount)
  if (!a.gt(0) || !a.isInteger())
    throw new DomainError('VALIDATION_FAILED', 'Số tiền phải là số nguyên đồng, lớn hơn 0')
  if (mode !== 'MANUAL' && allocations.length)
    throw new DomainError('VALIDATION_FAILED', 'Chỉ chọn phiếu phân bổ khi phân bổ "chọn từng phiếu"')
  if (mode === 'MANUAL') {
    if (sign >= 0)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Chỉ phân bổ được khi phiếu làm giảm công nợ (trả nợ NCC / thu nợ khách)',
      )
    const sum = allocations.reduce((s, x) => s.plus(x.amount), new D(0))
    if (sum.gt(a))
      throw new DomainError('VALIDATION_FAILED', 'Tổng tiền phân bổ cho các hóa đơn vượt số tiền phiếu')
    if (allocations.some((x) => !toD(x.amount).gt(0)))
      throw new DomainError('VALIDATION_FAILED', 'Số tiền phân bổ phải > 0')
  }
}

function pushAllocations(
  plan: LedgerPlan,
  partner: PartnerKey,
  creditDocType: string,
  creditDocId: string,
  list: AllocationInput[],
) {
  for (const x of list)
    plan.allocations.push({
      partner,
      creditDocType,
      creditDocId,
      debitDocType: x.docType,
      debitDocId: x.docId,
      amount: money(x.amount),
    })
}

function docHead(
  d: DocBase,
  a: { id: string; code: string; version: number; txnTime: Date; replacesDocId?: string },
) {
  return [
    a.id,
    a.code,
    d.branchId,
    'COMPLETED',
    a.txnTime,
    d.createdBy,
    d.note ?? null,
    d.source,
    d.clientUuid,
    a.version,
    a.replacesDocId ?? null,
  ] as const
}

const HEAD_COLS =
  'id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version, replaces_doc_id'
const HEAD_VALS = '$1,$2,$3,$4,$5,now(),$6,$7,$8,$9,$10,$11'

const onCancelled =
  (table: string): DocumentHandler<unknown>['onCancelled'] =>
  async (tx, saved, info) => {
    await tx.query(
      `UPDATE ${table} SET status = 'CANCELLED', cancelled_at = $3, cancel_reason = $4, replaced_by_doc_id = $5, updated_at = now()
       WHERE id = $1 AND version = $2`,
      [saved.docId, saved.version, info.at, info.reason, info.replacedByDocId ?? null],
    )
    if (table !== 'cash_docs') return
    // Phiếu chi gửi của chuyển tiền chi nhánh: phiếu chuyển sang "Đã hủy" trong CÙNG giao dịch ghi đảo (CR-056).
    // UPDATE có điều kiện: chi nhánh nhận vừa bấm "Nhận" (đã RECEIVED) → không dòng nào đổi → chặn, cả lệnh hủy lùi lại.
    const done = await tx.query(
      `UPDATE fund_branch_transfers SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now()
       WHERE send_doc_id = $1 AND status = 'SENT'`,
      [saved.docId, info.at, info.reason],
    )
    if (done.rowCount) return
    const t = (
      await tx.query<{ code: string; status: string }>(
        `SELECT code, status FROM fund_branch_transfers WHERE send_doc_id = $1 OR receive_doc_id = $1`,
        [saved.docId],
      )
    ).rows[0]
    if (t && t.status !== 'CANCELLED')
      throw new DomainError(
        'VALIDATION_FAILED',
        `Phiếu ${t.code} đã được nhận — muốn trả lại thì lập phiếu chuyển ngược về`,
      )
  }

/** Ghi dòng phiếu chuyển tiền chi nhánh trong giao dịch của bộ ghi sổ (CR-056). */
async function saveBranchTransfer(
  tx: Parameters<DocumentHandler<CashDoc>['saveDocument']>[0],
  d: CashDoc,
  a: { id: string; txnTime: Date },
) {
  const bt = d.branchTransfer
  if (!bt) return
  if (bt.op === 'SEND') {
    // Khóa tư vấn giữ mã CTQ không trùng (nhả khi giao dịch ghi sổ kết thúc).
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('cashbook:fund_branch_transfers'))`)
    const n = (
      await tx.query<{ n: string }>(
        `SELECT COALESCE(MAX(substring(code FROM '^CTQ(\\d+)$')::int), 0) + 1 AS n FROM fund_branch_transfers`,
      )
    ).rows[0]!.n
    await tx.query(
      `INSERT INTO fund_branch_transfers(id, code, from_branch_id, to_branch_id, from_fund_id, to_fund_id, amount, status, note,
         send_doc_id, receive_doc_id, sent_by, sent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'SENT',$8,$9,$10,$11,$12)`,
      [
        a.id,
        `CTQ${String(n).padStart(6, '0')}`,
        d.branchId,
        bt.toBranchId,
        d.fundId,
        bt.toFundId,
        d.amount,
        bt.note,
        a.id,
        bt.receiveDocId,
        d.createdBy,
        a.txnTime,
      ],
    )
    return
  }
  // Nhận: UPDATE có điều kiện — phiếu vừa bị hủy / đã nhận bởi lệnh khác → không dòng nào đổi → phiếu thu lùi lại.
  const r = await tx.query(
    `UPDATE fund_branch_transfers SET status = 'RECEIVED', to_fund_id = $2, received_by = $3, received_at = $4, updated_at = now()
     WHERE id = $1 AND status = 'SENT' AND receive_doc_id = $5 AND to_branch_id = $6`,
    [bt.transferId, d.fundId, d.createdBy, a.txnTime, a.id, d.branchId],
  )
  if (!r.rowCount)
    throw new DomainError('VALIDATION_FAILED', 'Phiếu chuyển tiền đã hủy hoặc đã được nhận — tải lại trang')
}

export function cashDocHandler(docType: 'PT' | 'PC'): DocumentHandler<CashDoc> {
  return {
    docType,
    replaceCodePolicy: 'SUFFIX',
    presetId: (d) => d.id,
    validateStatic(d) {
      if (d.docType !== docType) throw new Error('Sai loại phiếu')
      staticChecks(d.amount, d.allocations, d.allocationMode, debtSign(d))
      if (d.transfer && (d.docType !== 'PC' || d.transfer.toFundId === d.fundId))
        throw new DomainError('VALIDATION_FAILED', 'Chuyển quỹ: quỹ nhận phải khác quỹ chuyển')
    },
    lockKeys(d) {
      const sign = debtSign(d)
      return {
        stock: [],
        partners: sign !== 0 ? [{ type: d.partnerType as 'CUSTOMER' | 'SUPPLIER', id: d.partnerId! }] : [],
        cashLimitFunds:
          d.blockOverdraft && d.docType === 'PC' && d.fundIsCash
            ? [{ fundId: d.fundId, branchId: d.branchId }]
            : [],
      }
    },
    buildLedgerPlan(d): LedgerPlan {
      const plan = emptyPlan()
      const amount = money(d.amount)
      const partner =
        isDebtPartner(d.partnerType) && d.partnerId ? { type: d.partnerType, id: d.partnerId } : undefined
      plan.cash.push({
        fundId: d.fundId,
        direction: d.docType === 'PT' ? 'IN' : 'OUT',
        amount,
        method: d.method as PaymentMethod,
        voucherTypeId: d.voucherTypeId,
        affectsPnl: d.businessResult,
        useDocCode: true,
        ...(d.note ? { note: d.note } : {}),
        ...(partner
          ? { partner: { ...partner, ...(d.payerPayeeName ? { name: d.payerPayeeName } : {}) } }
          : {}),
        ...(!partner && d.payerPayeeName ? { payerPayeeName: d.payerPayeeName } : {}),
      })
      if (d.transfer)
        plan.cash.push({
          fundId: d.transfer.toFundId,
          direction: 'IN',
          amount,
          method: d.method as PaymentMethod,
          voucherTypeId: d.transfer.inVoucherTypeId,
          affectsPnl: false,
          ...(d.note ? { note: d.note } : {}),
        })
      const sign = debtSign(d)
      if (sign !== 0) {
        const pk = { type: d.partnerType as 'CUSTOMER' | 'SUPPLIER', id: d.partnerId! }
        plan.partner.push({
          type: pk.type,
          partnerId: pk.id,
          amountChange: money(sign < 0 ? amount.neg() : amount),
        })
        pushAllocations(plan, pk, d.docType, d.id, d.allocations)
      }
      return plan
    },
    checkConstraints(d, _plan, snap): Violation[] {
      // CR-056: hạn mức nợ kiểm trên số dư ĐÃ KHÓA → 2 phiếu chi cùng lúc cho 1 khách không cùng lọt hạn mức.
      // Sửa phiếu: số dư lúc này đã đảo phiếu cũ, nên sửa giảm tiền không bị chặn oan.
      if (!d.blockDebtLimit || d.partnerType !== 'CUSTOMER' || !d.partnerId || debtSign(d) !== 1) return []
      const p = snap.partner('CUSTOMER', d.partnerId)
      if (p.debtLimit === null) return []
      const after = toD(p.debt).plus(d.amount)
      if (!after.gt(p.debtLimit)) return []
      return [
        {
          code: 'DEBT_LIMIT_EXCEEDED',
          message: `Nợ sau giao dịch ${after.toString()} vượt hạn mức ${p.debtLimit.toString()}`,
          details: { debtAfter: after.toString() },
        },
      ]
    },
    async saveDocument(tx, d, a) {
      await tx.query(
        `INSERT INTO cash_docs(${HEAD_COLS}, doc_type, fund_id, voucher_type_id, method, amount, partner_type, partner_id, payer_payee_name,
           business_result, allocation_mode, related_doc_type, related_doc_id)
         VALUES (${HEAD_VALS},$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [
          ...docHead(d, a),
          d.docType,
          d.fundId,
          d.voucherTypeId,
          d.method,
          d.amount,
          d.partnerType ?? null,
          d.partnerId ?? null,
          d.payerPayeeName ?? null,
          d.businessResult,
          d.allocationMode,
          d.relatedDocType ?? (d.transfer ? 'FUND_TRANSFER' : null),
          d.relatedDocId ?? (d.transfer ? d.transfer.toFundId : null),
        ],
      )
      for (const x of d.allocations)
        await tx.query(
          `INSERT INTO cash_doc_allocations(id, cash_doc_id, target_doc_type, target_doc_id, amount) VALUES (gen_random_uuid(),$1,$2,$3,$4)`,
          [a.id, x.docType, x.docId, x.amount],
        )
      await saveBranchTransfer(tx, d, a)
    },
    onCancelled: onCancelled('cash_docs') as DocumentHandler<CashDoc>['onCancelled'],
  }
}

export interface PaymentDiscountDoc extends DocBase {
  partnerType: 'CUSTOMER' | 'SUPPLIER'
  partnerId: string
  amount: string
  allocationMode: AllocationMode
  allocations: AllocationInput[]
}

/** CKTT: đối tác chiết khấu → giảm nợ, không có tiền. */
export const paymentDiscountHandler: DocumentHandler<PaymentDiscountDoc> = {
  docType: 'CKTT',
  replaceCodePolicy: 'SUFFIX',
  presetId: (d) => d.id,
  validateStatic(d) {
    staticChecks(d.amount, d.allocations, d.allocationMode, -1)
  },
  lockKeys: (d) => ({ stock: [], partners: [{ type: d.partnerType, id: d.partnerId }] }),
  buildLedgerPlan(d) {
    const plan = emptyPlan()
    const pk = { type: d.partnerType, id: d.partnerId }
    plan.partner.push({
      type: d.partnerType,
      partnerId: d.partnerId,
      amountChange: money(toD(d.amount).neg()),
    })
    pushAllocations(plan, pk, 'CKTT', d.id, d.allocations)
    return plan
  },
  // CR-045: chiết khấu thanh toán không vượt số đối tác đang nợ (kiểm sau khóa số dư đối tác).
  checkConstraints(d, _plan, snap): Violation[] {
    const debt = snap.partner(d.partnerType, d.partnerId).debt
    if (toD(d.amount).gt(debt))
      return [
        {
          code: 'VALIDATION_FAILED',
          message: debt.gt(0)
            ? `Chiết khấu ${toD(d.amount).toString()}đ vượt số đang nợ ${debt.toString()}đ`
            : 'Đối tác không còn nợ — không chiết khấu thanh toán được',
          details: { debt: debt.toString() },
        },
      ]
    return []
  },
  async saveDocument(tx, d, a) {
    await tx.query(
      `INSERT INTO payment_discounts(${HEAD_COLS}, partner_type, partner_id, amount, allocation_mode) VALUES (${HEAD_VALS},$12,$13,$14,$15)`,
      [...docHead(d, a), d.partnerType, d.partnerId, d.amount, d.allocationMode],
    )
  },
  onCancelled: onCancelled('payment_discounts') as DocumentHandler<PaymentDiscountDoc>['onCancelled'],
}

export interface DebtAdjustmentDoc extends DocBase {
  partnerType: 'CUSTOMER' | 'SUPPLIER'
  partnerId: string
  /** Giá trị nợ sau điều chỉnh (nợ − khoản có chưa phân bổ). Âm = đối tác đang có tiền dư. */
  newDebt: string
  /** CR-033: "nợ từ ngày" (YYYY-MM-DD) — ngày phát sinh gốc khi nhập nợ đầu kỳ; chỉ dùng khi nợ tăng. */
  debtSince?: string | null
}

/** DCN: đưa số nợ về giá trị mới (nhập nợ đầu kỳ, sửa sai lệch). Phần chênh = mới − cũ lúc ghi sổ. */
export const debtAdjustmentHandler: DocumentHandler<DebtAdjustmentDoc> = {
  docType: 'DCN',
  replaceCodePolicy: 'SUFFIX',
  presetId: (d) => d.id,
  validateStatic(d, ctx) {
    if (!toD(d.newDebt).isInteger())
      throw new DomainError('VALIDATION_FAILED', 'Số nợ phải là số nguyên đồng')
    if (d.debtSince && d.debtSince > businessDate(ctx.now))
      throw new DomainError('VALIDATION_FAILED', '"Nợ từ ngày" không được sau ngày hôm nay')
  },
  lockKeys: (d) => ({ stock: [], partners: [{ type: d.partnerType, id: d.partnerId }] }),
  buildLedgerPlan(d, snap) {
    const plan = emptyPlan()
    const p = snap.partner(d.partnerType, d.partnerId)
    const delta = toD(d.newDebt).minus(p.debt) // debt đã là số ròng (nợ − tiền dư), không trừ dư lần 2
    if (!delta.isZero())
      plan.partner.push({
        type: d.partnerType,
        partnerId: d.partnerId,
        amountChange: money(delta),
        ...(d.debtSince && delta.gt(0) ? { openSince: new Date(`${d.debtSince}T00:00:00+07:00`) } : {}),
      })
    return plan
  },
  checkConstraints(_d, plan): Violation[] {
    return plan.partner.length
      ? []
      : [{ code: 'VALIDATION_FAILED', message: 'Số nợ mới bằng số nợ hiện tại — không cần điều chỉnh' }]
  },
  async saveDocument(tx, d, a) {
    const b = await PartnerQuery.balance(tx, { type: d.partnerType, partnerId: d.partnerId })
    const delta = toD(d.newDebt).minus(b.debt)
    await tx.query(
      `INSERT INTO debt_adjustments(${HEAD_COLS}, partner_type, partner_id, new_debt, delta, debt_since)
       VALUES (${HEAD_VALS},$12,$13,$14,$15,$16)`,
      [
        ...docHead(d, a),
        d.partnerType,
        d.partnerId,
        d.newDebt,
        money(delta).toString(),
        d.debtSince && delta.gt(0) ? d.debtSince : null,
      ],
    )
  },
  onCancelled: onCancelled('debt_adjustments') as DocumentHandler<DebtAdjustmentDoc>['onCancelled'],
}
