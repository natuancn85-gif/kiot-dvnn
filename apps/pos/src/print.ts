/**
 * In trên máy bán (S16): dùng mẫu in của chi nhánh (sửa ở web → Thiết lập → Mẫu in), khổ giấy chọn theo máy
 * (K80 / K57 / A4). Mẫu tải lúc online được nhớ trong máy → mất mạng vẫn in được (chuẩn bị S19).
 * In qua trình duyệt: Chrome `--kiosk-printing` in thẳng không hỏi (docs/huong-dan/in-an.md).
 */
import { builtinTemplate, renderTemplate } from '@kiot/contracts'
import {
  type InvoicePrintInput,
  type ShiftPrintInput,
  type ShopInfo,
  invoicePrintData,
  printHtml,
  resolveTemplate,
  shiftPrintData,
} from '@kiot/ui'
import { api } from './api'

export type PaperChoice = 'K80' | 'K57' | 'A4'
const LS_PAPER = 'kiot.pos.paper'
const LS_TPL = (docType: string, paper: string) => `kiot.pos.tpl.${docType}.${paper}`

export function paperSetting(): PaperChoice {
  try {
    const v = localStorage.getItem(LS_PAPER)
    return v === 'K57' || v === 'A4' ? v : 'K80'
  } catch {
    return 'K80'
  }
}
export function setPaperSetting(p: PaperChoice): void {
  try {
    localStorage.setItem(LS_PAPER, p)
  } catch {
    /* bỏ qua */
  }
}

/** Mẫu đang dùng: hỏi máy chủ (mẫu mặc định chi nhánh theo khổ) → nhớ lại; lỗi mạng → bản đã nhớ → mẫu gốc. */
export async function templateFor(docType: string, paper: string): Promise<string> {
  try {
    const t = await resolveTemplate(api, docType, { paperSize: paper })
    try {
      localStorage.setItem(LS_TPL(docType, paper), t.html)
    } catch {
      /* đầy bộ nhớ → bỏ qua */
    }
    return t.html
  } catch {
    try {
      const cached = localStorage.getItem(LS_TPL(docType, paper))
      if (cached) return cached
    } catch {
      /* bỏ qua */
    }
    return builtinTemplate(docType, paper).html
  }
}

/** HTML hóa đơn từ mẫu (hàm thuần — test được). */
export const receiptHtml = (
  tpl: string,
  shop: ShopInfo,
  d: InvoicePrintInput,
  reprint = false,
  provisional = false,
): string => renderTemplate(tpl, invoicePrintData(shop, d, { reprint, provisional }))

export async function printInvoiceDoc(shop: ShopInfo, d: InvoicePrintInput, reprint = false): Promise<void> {
  printHtml(receiptHtml(await templateFor('HD', paperSetting()), shop, d, reprint))
}

/** Phiếu tạm tính (KV-015): cùng mẫu hóa đơn, tiêu đề "PHIẾU TẠM TÍNH", chưa lập hóa đơn. */
export async function printProvisionalDoc(shop: ShopInfo, d: InvoicePrintInput): Promise<void> {
  printHtml(receiptHtml(await templateFor('HD', paperSetting()), shop, d, false, true))
}

export async function printShiftDoc(shop: ShopInfo, s: ShiftPrintInput): Promise<void> {
  const paper = paperSetting() === 'A4' ? 'A4' : 'K80'
  printHtml(renderTemplate(await templateFor('KC', paper), shiftPrintData(shop, s)))
}
