/**
 * In hóa đơn khổ K80 qua trình duyệt (mẫu tạm — mẫu chuẩn ở S16; 11 I5).
 * In bằng iframe ẩn → hộp in của trình duyệt (chạy Chrome `--kiosk-printing` thì in thẳng không hỏi).
 */
import { toD } from '@kiot/domain-core'
import { formatDateTime, formatMoney, formatQty } from '@kiot/ui'

export interface ReceiptData {
  code: string
  txnTime: string
  branchName: string
  branchAddress?: string | null
  branchPhone?: string | null
  cashierName: string
  customer: { name: string; phone: string | null } | null
  lines: {
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    lineDiscount: string
    grossAmount: string
  }[]
  totals: {
    totalGoods: string
    lineDiscountTotal: string
    discount: string
    surchargeTotal: string
    cashRounding: string
    total: string
    paid: string
    debt: string
    customerGiven: string | null
    change: string
    vatTotal: string
  }
  taxMode: string
  payments: { method: string; amount: string }[]
  reprint?: boolean
}

const METHOD: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
  QR: 'QR',
}
const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const nz = (v: string | null | undefined) => !!v && v !== '0' && v !== '0.00'

export function receiptHtml(r: ReceiptData): string {
  const row = (a: string, b: string, bold = false) =>
    `<tr${bold ? ' class="b"' : ''}><td>${esc(a)}</td><td class="r">${esc(b)}</td></tr>`
  const lines = r.lines
    .map(
      (l) =>
        `<tr><td colspan="2">${esc(l.productName)}${l.unitName ? ` (${esc(l.unitName)})` : ''}</td></tr>` +
        `<tr><td class="s">${formatQty(l.qty)} × ${formatMoney(l.unitPrice)}${nz(l.lineDiscount) ? ` − ${formatMoney(l.lineDiscount)}` : ''}</td>` +
        `<td class="r">${formatMoney(l.grossAmount)}</td></tr>`,
    )
    .join('')
  const t = r.totals
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(r.code)}</title><style>
@page { size: 80mm auto; margin: 3mm }
body { font: 12px/1.35 Arial, sans-serif; width: 74mm; margin: 0 auto; color: #000 }
h1 { font-size: 15px; text-align: center; margin: 0 0 2px } .c { text-align: center } .s { font-size: 11px }
table { width: 100%; border-collapse: collapse } td { padding: 1px 0; vertical-align: top } .r { text-align: right; white-space: nowrap }
.b td { font-weight: 700; font-size: 13px } hr { border: 0; border-top: 1px dashed #000; margin: 4px 0 }
</style></head><body>
<h1>${esc(r.branchName)}</h1>
${r.branchAddress ? `<div class="c s">${esc(r.branchAddress)}</div>` : ''}${r.branchPhone ? `<div class="c s">ĐT: ${esc(r.branchPhone)}</div>` : ''}
<hr><div class="c"><b>HÓA ĐƠN BÁN HÀNG${r.reprint ? ' (IN LẠI)' : ''}</b></div>
<div class="c s">Số: ${esc(r.code)} — ${formatDateTime(r.txnTime)}</div>
<div class="s">Thu ngân: ${esc(r.cashierName)}</div>
<div class="s">Khách: ${r.customer ? esc(r.customer.name) + (r.customer.phone ? ' — ' + esc(r.customer.phone) : '') : 'Khách lẻ'}</div>
<hr><table>${lines}</table><hr><table>
${row('Tổng tiền hàng', formatMoney(t.totalGoods))}
${nz(t.lineDiscountTotal) || nz(t.discount) ? row('Giảm giá', formatMoney(toD(t.lineDiscountTotal).plus(t.discount).toString())) : ''}
${nz(t.surchargeTotal) ? row('Thu khác', formatMoney(t.surchargeTotal)) : ''}
${r.taxMode !== 'NONE' && nz(t.vatTotal) ? row(r.taxMode === 'INCLUSIVE' ? 'Trong đó thuế GTGT' : 'Thuế GTGT', formatMoney(t.vatTotal)) : ''}
${nz(t.cashRounding) ? row('Làm tròn', formatMoney(t.cashRounding)) : ''}
${row('Khách cần trả', formatMoney(t.total), true)}
${r.payments.map((p) => row(METHOD[p.method] ?? p.method, formatMoney(p.amount))).join('')}
${t.customerGiven ? row('Khách đưa (tiền mặt)', formatMoney(t.customerGiven)) : ''}
${nz(t.change) ? row('Tiền thừa trả khách', formatMoney(t.change)) : ''}
${nz(t.debt) ? row('Còn nợ', formatMoney(t.debt), true) : ''}
</table><hr><div class="c">Cảm ơn quý khách!</div></body></html>`
}

/** In qua iframe ẩn. Trả về sau khi đã gọi print (không chờ người dùng bấm). */
export function printReceipt(r: ReceiptData): void {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(f)
  const doc = f.contentDocument!
  doc.open()
  doc.write(receiptHtml(r))
  doc.close()
  setTimeout(() => {
    try {
      f.contentWindow?.focus()
      f.contentWindow?.print()
    } finally {
      setTimeout(() => f.remove(), 1000)
    }
  }, 50)
}
