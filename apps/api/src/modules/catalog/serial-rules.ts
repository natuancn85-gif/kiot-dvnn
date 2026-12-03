/**
 * CR-035 (KV-069): kiểm serial / IMEI trên dòng chứng từ. Chi nhánh tắt Serial/IMEI → bỏ qua serial gửi lên.
 * Chi nhánh bật: hàng theo dõi serial — có nhập thì số serial = SL (đơn vị cơ bản, nguyên); không nhập mà hàng "bắt buộc serial" → lỗi.
 * QĐ-10: hàng không bắt buộc thì để trống được.
 */
import { DomainError } from '@kiot/contracts'
import type { Decimal } from '@kiot/domain-core'
import { chuanSerial } from '@kiot/posting-engine'
import type { ProductForDocument } from './catalog.query'

export interface SerialLineIn {
  product: Pick<ProductForDocument, 'code' | 'isSerialTracked' | 'serialRequired'>
  baseQty: Decimal
  serials?: string[] | null
}

export function serialsForLines(enabled: boolean, lines: SerialLineIn[]): (string[] | null)[] {
  return lines.map((l, i) => {
    if (!enabled) return null
    const xs = chuanSerial(l.serials ?? [])
    if (!l.product.isSerialTracked) {
      if (xs.length)
        throw new DomainError(
          'VALIDATION_FAILED',
          `Dòng ${i + 1}: hàng ${l.product.code} không quản lý Serial/IMEI`,
        )
      return null
    }
    if (!xs.length) {
      if (l.product.serialRequired)
        throw new DomainError('SERIAL_REQUIRED', `Dòng ${i + 1}: nhập Serial/IMEI cho hàng ${l.product.code}`)
      return null
    }
    if (!l.baseQty.isInteger() || !l.baseQty.abs().eq(xs.length))
      throw new DomainError(
        'VALIDATION_FAILED',
        `Dòng ${i + 1}: hàng ${l.product.code} có ${xs.length} serial nhưng số lượng là ${l.baseQty.abs().toString()}`,
      )
    return xs
  })
}
