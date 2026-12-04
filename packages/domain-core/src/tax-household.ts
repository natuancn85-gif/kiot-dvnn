/**
 * Thuế hộ kinh doanh từ 2026 (CR-037 — module Thuế & Kế toán). Hàm thuần: máy chủ dùng để lập số liệu tờ khai quý / năm.
 *
 * Quy tắc (bỏ thuế khoán từ 01/01/2026; Luật Thuế GTGT, TNCN sửa đổi; Thông tư 152/2025/TT-BTC về sổ sách):
 * - Doanh thu năm ≤ 500 triệu: không nộp GTGT, TNCN — chỉ thông báo doanh thu.
 * - Vượt 500 triệu: GTGT = doanh thu × tỷ lệ % theo ngành, tính **từ quý doanh thu lũy kế vượt ngưỡng** (cả doanh thu quý đó).
 * - TNCN theo tỷ lệ (phương pháp RATE, doanh thu ≤ 3 tỷ): (doanh thu − phần được trừ 500 triệu/năm) × tỷ lệ % theo ngành.
 *   Phần được trừ dùng dần theo quý (lũy kế), phân bổ cho các ngành theo doanh thu (dồn phần lẻ vào dòng cuối — 12 §1.2).
 * - TNCN theo lợi nhuận (phương pháp PROFIT, bắt buộc khi doanh thu > 3 tỷ): (doanh thu − chi phí hợp lý) × 15% / 17% / 20%
 *   theo doanh thu lũy kế năm (< 3 tỷ / 3–50 tỷ / > 50 tỷ). Số quý là tạm tính; quyết toán năm do chủ hộ tự làm.
 * Tỷ lệ % theo ngành là giá trị pháp luật hiện hành — đổi luật thì sửa bảng dưới (không lưu trong CSDL).
 */
import { D, type Decimal, type DecimalInput, roundMoney, sum, toD } from './decimal'
import { allocate } from './amounts'

export type HkdGroupCode = 'GOODS' | 'SERVICE' | 'RENTAL' | 'PRODUCTION' | 'OTHER'

export interface HkdTaxGroup {
  code: HkdGroupCode
  label: string
  /** Tỷ lệ GTGT trên doanh thu, % (chuỗi — không dùng number cho tỷ lệ tiền). */
  vatRate: string
  /** Tỷ lệ TNCN trên doanh thu (phương pháp tỷ lệ), %. */
  pitRate: string
}

export const HKD_TAX_GROUPS: readonly HkdTaxGroup[] = [
  { code: 'GOODS', label: 'Phân phối, cung cấp hàng hóa', vatRate: '1', pitRate: '0.5' },
  {
    code: 'SERVICE',
    label: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu',
    vatRate: '5',
    pitRate: '2',
  },
  { code: 'RENTAL', label: 'Cho thuê tài sản, đại lý', vatRate: '5', pitRate: '5' },
  {
    code: 'PRODUCTION',
    label: 'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu',
    vatRate: '3',
    pitRate: '1.5',
  },
  { code: 'OTHER', label: 'Hoạt động kinh doanh khác', vatRate: '2', pitRate: '1' },
]
export const HKD_GROUP_CODES = HKD_TAX_GROUPS.map((g) => g.code)
export const isHkdGroup = (c: string): c is HkdGroupCode => (HKD_GROUP_CODES as string[]).includes(c)
export const hkdGroup = (c: string): HkdTaxGroup =>
  HKD_TAX_GROUPS.find((g) => g.code === c) ?? HKD_TAX_GROUPS[0]!

/** Ngưỡng doanh thu năm không phải nộp thuế (đồng). */
export const HKD_EXEMPT_THRESHOLD = '500000000'
/** Doanh thu năm trên mức này bắt buộc tính TNCN theo lợi nhuận. */
export const HKD_PROFIT_REQUIRED_FROM = '3000000000'

/** Thuế suất TNCN theo lợi nhuận, % — theo doanh thu năm. */
export function hkdProfitRate(annualRevenue: DecimalInput): string {
  const r = toD(annualRevenue)
  if (r.gt('50000000000')) return '20'
  if (r.gt(HKD_PROFIT_REQUIRED_FROM)) return '17'
  return '15'
}

export type HkdMethod = 'RATE' | 'PROFIT'

export interface HkdQuarterInput {
  /** Quý đang khai 1..4. */
  quarter: number
  /** Doanh thu tính thuế (gồm thuế, phụ thu; trừ hàng trả) theo quý → theo ngành. Quý chưa có = thiếu khóa. */
  revenue: Partial<Record<number, Partial<Record<HkdGroupCode, DecimalInput>>>>
  method: HkdMethod
  /** Phương pháp lợi nhuận: chi phí hợp lý của quý đang khai (giá vốn + chi phí khác). */
  expenses?: DecimalInput
}

export interface HkdGroupLine {
  group: HkdGroupCode
  label: string
  revenue: string
  vatRate: string
  vat: string
  /** Doanh thu được trừ (phần 500 triệu dùng ở quý này) — chỉ phương pháp tỷ lệ. */
  pitDeduction: string
  pitRate: string
  pit: string
}

export interface HkdQuarterResult {
  quarter: number
  method: HkdMethod
  /** Phương pháp thực dùng: doanh thu lũy kế > 3 tỷ thì buộc PROFIT. */
  effectiveMethod: HkdMethod
  revenue: string
  cumulativeBefore: string
  cumulativeRevenue: string
  /** Lũy kế đến hết quý vẫn ≤ 500 triệu → chỉ thông báo doanh thu. */
  belowThreshold: boolean
  lines: HkdGroupLine[]
  vat: string
  pit: string
  /** Phương pháp lợi nhuận. */
  expenses?: string
  taxableIncome?: string
  profitRate?: string
  notes: string[]
}

const s = (d: Decimal) => d.toString()
const pct = (base: Decimal, rate: string) => roundMoney(base.times(rate).div(100))

/** Số liệu tờ khai quý của hộ kinh doanh (mẫu 01/CNKD — kê khai theo quý). */
export function computeHkdQuarter(input: HkdQuarterInput): HkdQuarterResult {
  const q = input.quarter
  if (!Number.isInteger(q) || q < 1 || q > 4) throw new Error('quarter 1..4')
  const qRev = (k: number) => sum(HKD_GROUP_CODES.map((g) => toD(input.revenue[k]?.[g] ?? 0)))
  let before = new D(0)
  for (let k = 1; k < q; k++) before = before.plus(qRev(k))
  const cur = input.revenue[q] ?? {}
  const groups = HKD_TAX_GROUPS.filter((g) => !toD(cur[g.code] ?? 0).isZero())
  const revs = groups.map((g) => toD(cur[g.code] ?? 0))
  const total = sum(revs)
  const cum = before.plus(total)
  const threshold = toD(HKD_EXEMPT_THRESHOLD)
  const below = cum.lte(threshold)
  const notes: string[] = []
  const effective: HkdMethod = cum.gt(HKD_PROFIT_REQUIRED_FROM) ? 'PROFIT' : input.method
  if (effective !== input.method)
    notes.push('Doanh thu lũy kế năm trên 3 tỷ: thuế TNCN bắt buộc tính theo lợi nhuận.')
  if (below) notes.push('Doanh thu lũy kế năm chưa vượt 500 triệu: không phát sinh thuế GTGT, TNCN.')
  else if (before.lte(threshold))
    notes.push('Quý này doanh thu lũy kế vượt 500 triệu: bắt đầu tính thuế từ quý này.')

  // Phần được trừ 500 triệu (TNCN theo tỷ lệ): còn lại = 500tr − lũy kế quý trước; dùng tối đa bằng doanh thu quý.
  const remaining = D.max(threshold.minus(before), 0)
  const used = effective === 'RATE' && !below ? D.min(remaining, D.max(total, 0)) : new D(0)
  const ded = used.isZero() ? revs.map(() => new D(0)) : allocate(used, revs).map((x) => toD(x))
  const lines: HkdGroupLine[] = groups.map((g, i) => {
    const rev = revs[i]!
    const vat = below ? new D(0) : D.max(pct(rev, g.vatRate), 0)
    const pit = below || effective === 'PROFIT' ? new D(0) : D.max(pct(rev.minus(ded[i]!), g.pitRate), 0)
    return {
      group: g.code,
      label: g.label,
      revenue: s(rev),
      vatRate: g.vatRate,
      vat: s(vat),
      pitDeduction: s(ded[i]!),
      pitRate: effective === 'PROFIT' ? '0' : g.pitRate,
      pit: s(pit),
    }
  })
  const out: HkdQuarterResult = {
    quarter: q,
    method: input.method,
    effectiveMethod: effective,
    revenue: s(total),
    cumulativeBefore: s(before),
    cumulativeRevenue: s(cum),
    belowThreshold: below,
    lines,
    vat: s(sum(lines.map((l) => toD(l.vat)))),
    pit: s(sum(lines.map((l) => toD(l.pit)))),
    notes,
  }
  if (effective === 'PROFIT') {
    const exp = toD(input.expenses ?? 0)
    const income = D.max(total.minus(exp), 0)
    const rate = hkdProfitRate(cum)
    out.expenses = s(exp)
    out.taxableIncome = s(income)
    out.profitRate = rate
    out.pit = s(below ? new D(0) : pct(income, rate))
    notes.push('TNCN theo lợi nhuận là số tạm tính theo quý; quyết toán năm theo sổ S2c.')
  }
  return out
}
