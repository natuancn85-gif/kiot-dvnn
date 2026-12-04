/**
 * Rà bảo mật 04/12/2026: tệp Excel (.xlsx = tệp nén ZIP) tải lên được đọc hết vào bộ nhớ — tệp "bom nén" (vài MB nén, vài GB
 * khi giải) làm treo API. Đọc mục lục ZIP (không giải nén) và chặn trước khi đưa cho ExcelJS.
 */
import { DomainError } from '@kiot/contracts'

/** Tổng dung lượng sau giải nén tối đa (một tệp ~100.000 dòng hàng chỉ khoảng 30–60 MB). */
export const XLSX_MAX_UNZIPPED = 200 * 1024 * 1024
export const XLSX_MAX_ENTRIES = 5_000

const EOCD = 0x06054b50
const CEN = 0x02014b50

export function assertXlsxSafe(buf: Buffer): void {
  const bad = () => new DomainError('VALIDATION_FAILED', 'File không đúng định dạng Excel (.xlsx)')
  // Bản ghi cuối mục lục: 22 byte + chú thích (≤ 65535 byte) ở cuối tệp.
  let eocd = -1
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 0xffff; i--)
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i
      break
    }
  if (eocd < 0) throw bad()
  const entries = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  if (entries === 0xffff || p === 0xffffffff || entries > XLSX_MAX_ENTRIES)
    throw new DomainError(
      'VALIDATION_FAILED',
      'File Excel quá lớn hoặc có cấu trúc lạ — chia nhỏ rồi nhập lại',
    )
  let total = 0
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN) throw bad()
    const size = buf.readUInt32LE(p + 24)
    if (size === 0xffffffff)
      throw new DomainError('VALIDATION_FAILED', 'File Excel quá lớn — chia nhỏ rồi nhập lại')
    total += size
    if (total > XLSX_MAX_UNZIPPED)
      throw new DomainError('VALIDATION_FAILED', 'File Excel quá lớn khi giải nén — chia nhỏ rồi nhập lại')
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
}
