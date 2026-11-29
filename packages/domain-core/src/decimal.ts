/**
 * Kiểu số dùng chung (tài liệu 12 §1.1–1.2; hợp đồng tích hợp mục 3.1).
 * Mọi giá trị là Decimal (decimal.js) gắn nhãn kiểu; đọc/ghi CSDL và JSON dạng chuỗi. Cấm `number`.
 */
import DecimalJs from 'decimal.js'

/** Bản Decimal riêng: 40 chữ số, làm tròn nửa lên (≥ 0,5 lên, đối xứng với số âm), không ký hiệu mũ. */
export const D = DecimalJs.clone({
  precision: 40,
  rounding: DecimalJs.ROUND_HALF_UP,
  toExpNeg: -40,
  toExpPos: 40,
})
export type Decimal = InstanceType<typeof D>
export type DecimalInput = Decimal | string | number | bigint

declare const brand: unique symbol
type Branded<T extends string> = Decimal & { readonly [brand]: T }

/** Tiền VNĐ — luôn nguyên đồng (cột numeric(18,2)). */
export type Money = Branded<'Money'>
/** Số lượng — 4 số lẻ (numeric(18,4)). */
export type Qty = Branded<'Qty'>
/** Đơn giá bán / nhập / trả — 4 số lẻ. */
export type UnitPrice = Branded<'UnitPrice'>
/** Giá vốn đơn vị, giá vốn bình quân, đơn giá thực thu — 6 số lẻ. */
export type UnitCost = Branded<'UnitCost'>
/** Giá trị tồn kho, value_change, cost_adjustment — 4 số lẻ. */
export type Value4 = Branded<'Value4'>
/** Tỷ lệ % (8 = 8%) — 4 số lẻ. */
export type Ratio = Branded<'Ratio'>

const at = <T extends Decimal>(x: DecimalInput, dp: number): T => new D(toD(x)).toDecimalPlaces(dp) as T

/** Chuyển giá trị bất kỳ sang Decimal. `number` chỉ chấp nhận số nguyên an toàn (tránh lỗi số thực). */
export function toD(x: DecimalInput): Decimal {
  if (typeof x === 'number' && !Number.isSafeInteger(x)) {
    throw new TypeError(`Không dùng số thực ${x} cho tiền/giá/SL — truyền chuỗi`)
  }
  return x instanceof D ? x : new D(typeof x === 'bigint' ? x.toString() : (x as string | number))
}

export const money = (x: DecimalInput): Money => at<Money>(x, 0)
export const qty = (x: DecimalInput): Qty => at<Qty>(x, 4)
export const unitPrice = (x: DecimalInput): UnitPrice => at<UnitPrice>(x, 4)
export const unitCost = (x: DecimalInput): UnitCost => at<UnitCost>(x, 6)
export const value4 = (x: DecimalInput): Value4 => at<Value4>(x, 4)
export const ratio = (x: DecimalInput): Ratio => at<Ratio>(x, 4)

/** Làm tròn tiền VNĐ: nửa lên, 0 số lẻ (12 §1.2). */
export const roundMoney = (x: DecimalInput): Money => money(x)

export const ZERO = new D(0)
export const isZero = (x: Decimal) => x.isZero()

/** Ghi ra chuỗi (CSDL / JSON). Không dùng ký hiệu mũ. */
export const str = (x: Decimal): string => x.toString()

export const sum = (xs: readonly Decimal[]): Decimal => xs.reduce<Decimal>((a, b) => a.plus(b), new D(0))
export const min = (a: Decimal, b: Decimal): Decimal => (a.lte(b) ? a : b)
export const max = (a: Decimal, b: Decimal): Decimal => (a.gte(b) ? a : b)
