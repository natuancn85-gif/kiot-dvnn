/**
 * Rà bảo mật 04/12/2026: tệp Excel (.xlsx = tệp nén ZIP) tải lên được đọc hết vào bộ nhớ — tệp "bom nén" (vài MB nén, vài GB
 * khi giải) làm treo API. Đọc mục lục ZIP và chặn trước khi đưa cho ExcelJS.
 * Vòng 2 (05/12/2026): không tin số kích thước ghi trong mục lục (làm giả được) — giải nén thật từng mục với trần dung lượng
 * (zlib `maxOutputLength`, không bao giờ cấp quá trần), lệch số ghi trong tệp → coi là tệp hỏng.
 */
import { inflateRawSync } from 'node:zlib'
import { DomainError } from '@kiot/contracts'

/** Tổng dung lượng sau giải nén tối đa (một tệp ~100.000 dòng hàng chỉ khoảng 30–60 MB). */
export const XLSX_MAX_UNZIPPED = 200 * 1024 * 1024
export const XLSX_MAX_ENTRIES = 5_000

const EOCD = 0x06054b50
const CEN = 0x02014b50
const LOC = 0x04034b50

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
  const tooBig = () =>
    new DomainError('VALIDATION_FAILED', 'File Excel quá lớn khi giải nén — chia nhỏ rồi nhập lại')
  const entries = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  if (entries === 0xffff || p === 0xffffffff || entries > XLSX_MAX_ENTRIES)
    throw new DomainError(
      'VALIDATION_FAILED',
      'File Excel quá lớn hoặc có cấu trúc lạ — chia nhỏ rồi nhập lại',
    )
  // Lượt 1: tổng dung lượng khai trong mục lục.
  const items: { method: number; csize: number; size: number; local: number }[] = []
  let total = 0
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN) throw bad()
    const it = {
      method: buf.readUInt16LE(p + 10),
      csize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      local: buf.readUInt32LE(p + 42),
    }
    if (it.size === 0xffffffff || it.csize === 0xffffffff || it.local === 0xffffffff) throw tooBig()
    total += it.size
    if (total > XLSX_MAX_UNZIPPED) throw tooBig()
    items.push(it)
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  // Lượt 2: giải nén thật, trần = số đã khai + 1 byte — giải ra nhiều hơn → tệp khai gian → chặn (không cấp thêm bộ nhớ).
  for (const it of items) {
    // Dữ liệu nén của mục: sau đầu mục cục bộ (30 byte + tên + phần thêm) — cùng cách ExcelJS / JSZip đọc.
    if (it.local + 30 > buf.length || buf.readUInt32LE(it.local) !== LOC) throw bad()
    const start = it.local + 30 + buf.readUInt16LE(it.local + 26) + buf.readUInt16LE(it.local + 28)
    if (start + it.csize > buf.length) throw bad()
    const data = buf.subarray(start, start + it.csize)
    let real: number
    if (it.method === 0) real = it.csize
    else if (it.method === 8) {
      try {
        real = inflateRawSync(data, { maxOutputLength: it.size + 1 }).length
      } catch (e) {
        if ((e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw tooBig()
        throw bad()
      }
    } else throw bad()
    if (real !== it.size) throw bad()
  }
}
