/**
 * S22 — Chuyển dữ liệu từ KiotViet: mô hình dữ liệu trung gian (đọc từ KiotViet API hoặc file Excel xuất từ KiotViet,
 * rồi mới đẩy vào app). Mọi số tiền / số lượng / giá giữ dạng CHUỖI thập phân (không dùng number).
 */

export interface NguonChiNhanh {
  /** Khóa của chi nhánh bên KiotViet (id API, hoặc tên chi nhánh khi đọc Excel). */
  khoa: string
  ten: string
  dienThoai: string
  diaChi: string
}

export interface NguonTon {
  /** `NguonChiNhanh.khoa` */
  chiNhanh: string
  soLuong: string
  giaVon: string
}

export interface NguonHang {
  ma: string
  maVach: string
  ten: string
  /** Nhóm hàng dạng "Cấp 1>>Cấp 2>>Cấp 3". */
  nhom: string
  thuongHieu: string
  loai: 'GOODS' | 'SERVICE' | 'COMBO'
  dvt: string
  giaBan: string
  tonMin: string
  tonMax: string
  moTa: string
  dangKinhDoanh: boolean
  /** Mã hàng đơn vị cơ bản (rỗng = chính nó là đơn vị cơ bản). */
  maCoBan: string
  heSo: string
  ton: NguonTon[]
}

export interface NguonKhach {
  ma: string
  ten: string
  dienThoai: string
  email: string
  ngaySinh: string
  gioiTinh: '' | 'Nam' | 'Nữ'
  toChuc: boolean
  congTy: string
  maSoThue: string
  diaChi: string
  khuVuc: string
  phuongXa: string
  nhom: string
  ghiChu: string
  /** Nợ cần thu hiện tại (dương = khách đang nợ mình). */
  no: string
  diem: string
  /** `NguonChiNhanh.khoa`; rỗng = chi nhánh đầu tiên. */
  chiNhanh: string
  /** KV-048 (CR-033): ngày phát sinh khoản nợ cũ nhất còn mở (YYYY-MM-DD) — tính từ hóa đơn KiotViet; rỗng = không rõ. */
  noTuNgay?: string
}

/** KV-071: người dùng KiotViet (chỉ thông tin tài khoản — Public API không trả vai trò / chi nhánh). */
export interface NguonNguoiDung {
  tenDangNhap: string
  ten: string
  dienThoai: string
  email: string
}

export interface NguonNcc {
  ma: string
  ten: string
  dienThoai: string
  email: string
  diaChi: string
  khuVuc: string
  phuongXa: string
  congTy: string
  maSoThue: string
  nhom: string
  ghiChu: string
  /** Nợ cần trả hiện tại (dương = mình đang nợ NCC). */
  no: string
  chiNhanh: string
}

export interface DuLieuNguon {
  chiNhanh: NguonChiNhanh[]
  hang: NguonHang[]
  khach: NguonKhach[]
  ncc: NguonNcc[]
  /** Tên mọi nhóm khách bên KiotViet, kể cả nhóm chưa có khách (KV-050). Không có = chỉ biết nhóm qua từng khách. */
  nhomKhach?: string[]
  /** KV-071: tài khoản người dùng KiotViet (chỉ có khi đọc qua API). */
  nguoiDung?: NguonNguoiDung[]
  /** Ghi chú cho người dùng (dữ liệu bị bỏ qua / sửa lại). */
  canhBao: string[]
}

// ───────────────────────── Số ─────────────────────────

const SO = /^-?\d+(\.\d+)?$/

/**
 * Đổi một giá trị số (JSON number, chuỗi "25.000", "0,335", "1,234.5") thành chuỗi thập phân chuẩn
 * với tối đa `le` chữ số sau dấu chấm, bỏ số 0 thừa. Rỗng / không đọc được → ''.
 */
export function chuanSo(v: unknown, le = 4): string {
  if (v === null || v === undefined || v === '') return ''
  let s: string
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return ''
    // Số thực từ JSON: in đủ chữ số rồi cắt theo `le` bằng phép làm tròn chuỗi bên dưới.
    s = v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 12 })
  } else {
    s = String(v)
      .replace(/\s/g, '')
      .replace(/đ|₫|vnd/gi, '')
    if (/^-?0,\d+$/.test(s))
      s = s.replace(',', '.') // 0,335
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s))
      s = s.replace(/\./g, '') // 25.000 (dấu nghìn VN)
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s))
      s = s.replace(/,/g, '') // 1,234.5
    else if (/^-?\d+,\d+$/.test(s)) s = s.replace(',', '.') // 0,335
  }
  if (!SO.test(s)) return ''
  return lamTron(s, le)
}

/** Làm tròn chuỗi thập phân về `le` chữ số (≥ 0,5 làm tròn ra xa số 0), bỏ số 0 thừa. */
export function lamTron(s: string, le: number): string {
  const am = s.startsWith('-')
  const [nguyen = '0', thapPhan = ''] = (am ? s.slice(1) : s).split('.')
  let digits = (nguyen + thapPhan.padEnd(le, '0').slice(0, le)).replace(/^0+(?=\d)/, '')
  const tiep = thapPhan.charAt(le)
  if (tiep && tiep >= '5') {
    // cộng 1 vào chữ số cuối
    const arr = digits.split('').map((c) => c.charCodeAt(0) - 48)
    let i = arr.length - 1
    while (i >= 0) {
      if (arr[i]! < 9) {
        arr[i]!++
        break
      }
      arr[i] = 0
      i--
    }
    if (i < 0) arr.unshift(1)
    digits = arr.join('')
  }
  digits = digits.padStart(le + 1, '0')
  const n = digits.slice(0, digits.length - le).replace(/^0+(?=\d)/, '')
  const f = le ? digits.slice(digits.length - le).replace(/0+$/, '') : ''
  const out = f ? `${n}.${f}` : n
  return am && out !== '0' ? `-${out}` : out
}

export const laSoKhong = (s: string) => !s || /^-?0+(\.0+)?$/.test(s)
export const laSoAm = (s: string) => s.startsWith('-') && !laSoKhong(s)

/** Cộng các chuỗi thập phân (để đối chiếu tổng). */
export function congSo(xs: string[], le = 4): string {
  const scale = 10n ** BigInt(le)
  let t = 0n
  for (const x of xs) {
    if (!x) continue
    const v = lamTron(x, le)
    const am = v.startsWith('-')
    const [a = '0', b = ''] = (am ? v.slice(1) : v).split('.')
    const n = BigInt(a) * scale + BigInt(b.padEnd(le, '0') || '0')
    t += am ? -n : n
  }
  const am = t < 0n
  const abs = am ? -t : t
  const s = `${abs / scale}.${(abs % scale).toString().padStart(le, '0')}`
  return lamTron(am ? `-${s}` : s, le)
}

// ───────────────────────── Chữ ─────────────────────────

/** So khớp tên không phân biệt hoa thường, dấu, khoảng trắng. */
export function chuanTen(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Ngày "1990-05-01T00:00:00", "01/05/1990", Date → "1990-05-01"; không đọc được → ''. */
export function chuanNgay(v: unknown): string {
  if (!v) return ''
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10)
  const s = String(v).trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s)
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  return ''
}

/**
 * KV-048 (CR-033): "nợ từ ngày" theo cách cũ trước (khách trả tiền thì trừ vào khoản nợ cũ nhất trước — giống app):
 * cộng dồn tiền hóa đơn từ mới về cũ đến khi đủ số nợ hiện tại → ngày của hóa đơn đó. Chưa đủ (nợ có từ trước các hóa đơn đọc được)
 * → ngày hóa đơn cũ nhất. `hoaDon` theo thứ tự bất kỳ; `tong` là chuỗi số đồng.
 */
export function tinhNoTuNgay(no: string, hoaDon: { ngay: string; tong: string }[]): string {
  if (!/^\d+$/.test(no) || no === '0' || !hoaDon.length) return ''
  const can = BigInt(no)
  const ds = hoaDon
    .filter((h) => h.ngay && /^-?\d+$/.test(h.tong))
    .sort((a, b) => (a.ngay < b.ngay ? 1 : a.ngay > b.ngay ? -1 : 0))
  let cong = 0n
  for (const h of ds) {
    cong += BigInt(h.tong)
    if (cong >= can) return h.ngay
  }
  return ds.at(-1)?.ngay ?? ''
}
