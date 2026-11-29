/**
 * Định dạng số kiểu Việt Nam: nghìn = ".", thập phân = ",". Giá trị luôn là CHUỖI số thập phân chuẩn
 * ("1234567", "0.335") — không chuyển sang number (CLAUDE.md luật cứng).
 */
import { toD } from '@kiot/domain-core'

function groupInt(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** "1234567.5" → "1.234.567,5". Bỏ số 0 thừa sau dấu phẩy. */
export function formatDecimal(v: string | null | undefined, maxScale = 4): string {
  if (v === null || v === undefined || v === '') return ''
  const d = toD(v)
  const fixed = d.toDecimalPlaces(maxScale).toFixed(maxScale)
  const neg = fixed.startsWith('-')
  const [i, f = ''] = (neg ? fixed.slice(1) : fixed).split('.')
  const frac = f.replace(/0+$/, '')
  return (neg ? '-' : '') + groupInt(i!) + (frac ? ',' + frac : '')
}

/** Tiền VNĐ: số nguyên, có dấu nghìn. */
export const formatMoney = (v: string | null | undefined): string => formatDecimal(v, 0)
/** Số lượng: tối đa 4 số lẻ (hàng cân 0,335 kg). */
export const formatQty = (v: string | null | undefined): string => formatDecimal(v, 4)

export interface ParsedDecimal {
  /** Giá trị chuẩn ("1234.5") hoặc "" khi ô trống. */
  value: string
  /** Chữ hiển thị trong ô ("1.234,5" — giữ dấu phẩy cuối khi đang gõ). */
  display: string
}

/**
 * Chuẩn hóa chữ người dùng gõ: bỏ dấu nghìn ".", "," là dấu thập phân, cắt số lẻ vượt maxScale.
 * Trả null nếu có ký tự không hợp lệ.
 */
export function parseDecimalText(
  text: string,
  maxScale: number,
  allowNegative = false,
): ParsedDecimal | null {
  const t = text.replace(/\s/g, '')
  if (t === '' || (allowNegative && t === '-')) return { value: '', display: t }
  const re = allowNegative ? /^-?[\d.]*(,\d*)?$/ : /^[\d.]*(,\d*)?$/
  if (!re.test(t)) return null
  const neg = t.startsWith('-')
  const body = neg ? t.slice(1) : t
  const [rawInt = '', rawFrac] = body.split(',')
  const intDigits = rawInt.replace(/\./g, '').replace(/^0+(?=\d)/, '')
  if (rawFrac !== undefined && maxScale === 0) return null
  const frac = rawFrac === undefined ? undefined : rawFrac.slice(0, maxScale)
  const intPart = intDigits === '' ? '0' : intDigits
  const value = (neg ? '-' : '') + intPart + (frac ? '.' + frac : '')
  const display = (neg ? '-' : '') + groupInt(intPart) + (frac !== undefined ? ',' + frac : '')
  return { value: value === '-0' ? '0' : value, display }
}

const dtf = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const df = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

export const formatDateTime = (iso: string | null | undefined): string =>
  iso ? dtf.format(new Date(iso)) : ''
/** 'YYYY-MM-DD' hoặc ISO → dd/mm/yyyy. */
export const formatDate = (s: string | null | undefined): string => {
  if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-')
    return `${d}/${m}/${y}`
  }
  return df.format(new Date(s))
}
