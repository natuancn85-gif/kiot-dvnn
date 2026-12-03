/**
 * Chuyển dữ liệu nguồn (KiotViet) sang đúng mẫu nhập của app — hàm thuần, có test (`chuyen-du-lieu.test.ts`).
 * Cột file Excel khớp với `IMPORT_COLUMNS` (catalog) và `COLUMNS` (customers / suppliers) của apps/api.
 */
import ExcelJS from 'exceljs'
import {
  chuanTen,
  congSo,
  laSoAm,
  laSoKhong,
  type DuLieuNguon,
  type NguonChiNhanh,
  type NguonHang,
  type NguonKhach,
  type NguonNcc,
} from './mo-hinh'

export const COT_HANG_APP = [
  'Mã hàng',
  'Mã vạch',
  'Tên hàng',
  'Nhóm hàng',
  'Thương hiệu',
  'Loại hàng',
  'Đơn vị tính',
  'Giá bán',
  'Thuế suất VAT (%)',
  'Tồn ít nhất',
  'Tồn nhiều nhất',
  'Mô tả',
  'Đang kinh doanh',
  'Mã hàng ĐVT cơ bản',
  'Hệ số quy đổi',
] as const
export const COT_KHACH_APP = [
  'Mã khách hàng',
  'Tên khách hàng',
  'Điện thoại',
  'SĐT phụ',
  'Email',
  'Ngày sinh',
  'Giới tính',
  'Loại khách',
  'Công ty',
  'Mã số thuế',
  'Địa chỉ',
  'Khu vực',
  'Phường/Xã',
  'Nhóm khách',
  'Hạn mức nợ',
  'Ghi chú',
] as const
export const COT_NCC_APP = [
  'Mã NCC',
  'Tên NCC',
  'Điện thoại',
  'Email',
  'Địa chỉ',
  'Khu vực',
  'Phường/Xã',
  'Công ty',
  'Mã số thuế',
  'Người liên hệ',
  'Nhóm NCC',
  'Ghi chú',
] as const

export const NHOM_MAC_DINH = 'Chưa phân nhóm'
const cat = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)

// ───────────────────────── Hàng hóa ─────────────────────────

export interface KetQuaHang {
  /** Dòng theo `COT_HANG_APP` — dòng đơn vị cơ bản trước. */
  dong: string[][]
  /** Hàng được nhập (mã) — để đối chiếu sau khi nhập. */
  maDaNhap: string[]
  boQua: { ma: string; ten: string; lyDo: string }[]
  canhBao: string[]
}

/** `maVachApp`: mã vạch đã có trong app → mã hàng đang dùng nó (mã vạch đã thuộc hàng khác thì bỏ, tránh lỗi cả file). */
export function chuyenHang(hang: NguonHang[], maVachApp: Map<string, string> = new Map()): KetQuaHang {
  const canhBao: string[] = []
  const boQua: KetQuaHang['boQua'] = []
  const maDaCo = new Set<string>()
  const maVachDaCo = new Set<string>()
  const byMa = new Map(hang.map((h) => [h.ma.toLowerCase(), h]))
  const nhan: NguonHang[] = []
  for (const h of hang) {
    if (!h.ten) {
      boQua.push({ ma: h.ma, ten: h.ten, lyDo: 'Thiếu tên hàng' })
      continue
    }
    if (h.loai === 'COMBO') {
      boQua.push({ ma: h.ma, ten: h.ten, lyDo: 'Hàng combo / đóng gói — app chưa nhập tự động, cần tạo tay' })
      continue
    }
    const k = h.ma.toLowerCase()
    if (h.ma && maDaCo.has(k)) {
      boQua.push({ ma: h.ma, ten: h.ten, lyDo: 'Trùng mã hàng với dòng trước' })
      continue
    }
    if (h.ma) maDaCo.add(k)
    nhan.push(h)
  }
  const coBan = (h: NguonHang): NguonHang | undefined => {
    if (!h.maCoBan) return undefined
    const b = byMa.get(h.maCoBan.toLowerCase())
    return b && !b.maCoBan && b.loai !== 'COMBO' && b.ten ? b : undefined
  }
  const dongCua = (h: NguonHang, base: NguonHang | undefined): string[] => {
    let maVach = h.maVach
    if (maVach && maVachDaCo.has(maVach)) {
      canhBao.push(`Hàng ${h.ma}: mã vạch ${maVach} trùng với hàng khác — bỏ mã vạch ở hàng này`)
      maVach = ''
    }
    const cuaApp = maVach ? maVachApp.get(maVach) : undefined
    if (cuaApp && cuaApp.toLowerCase() !== h.ma.toLowerCase()) {
      canhBao.push(
        `Hàng ${h.ma}: mã vạch ${maVach} đang dùng cho hàng ${cuaApp} trong app — bỏ mã vạch ở hàng này`,
      )
      maVach = ''
    }
    if (maVach) maVachDaCo.add(maVach)
    return [
      h.ma,
      maVach,
      cat(base ? base.ten : h.ten, 255),
      base ? '' : h.nhom || NHOM_MAC_DINH,
      base ? '' : h.thuongHieu,
      h.loai === 'SERVICE' ? 'Dịch vụ' : 'Hàng hóa',
      h.dvt,
      laSoAm(h.giaBan) ? '0' : h.giaBan || '0',
      '',
      base ? '' : h.tonMin,
      base ? '' : h.tonMax,
      base ? '' : h.moTa,
      h.dangKinhDoanh ? '1' : '0',
      base ? base.ma : '',
      base ? h.heSo : '',
    ]
  }
  const dongCoBan: string[][] = []
  const dongQuyDoi: string[][] = []
  for (const h of nhan) {
    const base = coBan(h)
    const heSoHopLe =
      base && /^\d+(\.\d+)?$/.test(h.heSo) && !/^(0|1)(\.0+)?$/.test(h.heSo) && !h.heSo.startsWith('0')
    if (h.maCoBan && !(base && heSoHopLe)) {
      canhBao.push(
        `Hàng ${h.ma}: ${base ? `hệ số quy đổi "${h.heSo}" không hợp lệ` : `không thấy hàng đơn vị cơ bản ${h.maCoBan}`} — nhập như hàng riêng`,
      )
      dongCoBan.push(dongCua({ ...h, maCoBan: '', heSo: '' }, undefined))
    } else if (base) dongQuyDoi.push(dongCua(h, base))
    else dongCoBan.push(dongCua(h, undefined))
  }
  return { dong: [...dongCoBan, ...dongQuyDoi], maDaNhap: nhan.map((h) => h.ma), boQua, canhBao }
}

// ───────────────────────── Tồn đầu kỳ ─────────────────────────

export interface DongTonDau {
  ma: string
  soLuong: string
  giaVon: string
}

/** Tồn đầu kỳ theo chi nhánh nguồn: chỉ hàng hóa (không dịch vụ / combo), đơn vị cơ bản, tồn > 0. */
export function tonDauKy(hang: NguonHang[]): { theoChiNhanh: Map<string, DongTonDau[]>; canhBao: string[] } {
  const canhBao: string[] = []
  const out = new Map<string, DongTonDau[]>()
  const maDaCo = new Set<string>()
  for (const h of hang) {
    if (h.loai !== 'GOODS' || h.maCoBan || !h.ten || !h.ma) continue
    if (maDaCo.has(h.ma.toLowerCase())) continue
    maDaCo.add(h.ma.toLowerCase())
    for (const t of h.ton) {
      if (laSoKhong(t.soLuong)) continue
      if (laSoAm(t.soLuong)) {
        canhBao.push(`Hàng ${h.ma}: tồn kho đang âm (${t.soLuong}) — nhập tồn đầu = 0`)
        continue
      }
      const ds = out.get(t.chiNhanh) ?? []
      ds.push({ ma: h.ma, soLuong: t.soLuong, giaVon: laSoAm(t.giaVon) ? '0' : t.giaVon || '0' })
      out.set(t.chiNhanh, ds)
    }
  }
  return { theoChiNhanh: out, canhBao }
}

// ───────────────────────── Khách hàng / NCC ─────────────────────────

/** Gom theo chi nhánh nguồn; SĐT trùng trong cùng chi nhánh (QĐ-09 không cho) → giữ ở người đầu, người sau ghi vào ghi chú. */
function theoChiNhanh<T extends { chiNhanh: string; dienThoai: string; ma: string; ghiChu: string }>(
  ds: T[],
  canhBao: string[],
  ten: string,
): Map<string, T[]> {
  const out = new Map<string, T[]>()
  const sdt = new Map<string, Map<string, string>>()
  for (const x0 of ds) {
    const x = { ...x0 }
    const so = x.dienThoai.replace(/[^\d+]/g, '')
    const daCo = sdt.get(x.chiNhanh) ?? new Map<string, string>()
    sdt.set(x.chiNhanh, daCo)
    if (so && daCo.has(so)) {
      canhBao.push(`${ten} ${x.ma}: SĐT ${x.dienThoai} trùng với ${daCo.get(so)} — chuyển SĐT vào ghi chú`)
      x.ghiChu = [x.ghiChu, `SĐT: ${x.dienThoai}`].filter(Boolean).join(' · ')
      x.dienThoai = ''
    } else if (so) daCo.set(so, x.ma)
    const l = out.get(x.chiNhanh) ?? []
    l.push(x)
    out.set(x.chiNhanh, l)
  }
  return out
}

export function chuyenKhach(khach: NguonKhach[]): {
  theoChiNhanh: Map<string, string[][]>
  canhBao: string[]
} {
  const canhBao: string[] = []
  const g = theoChiNhanh(
    khach.filter((k) => k.ten),
    canhBao,
    'Khách',
  )
  const out = new Map<string, string[][]>()
  for (const [cn, ds] of g)
    out.set(
      cn,
      ds.map((k) => [
        k.ma,
        cat(k.ten, 255),
        cat(k.dienThoai, 20),
        '',
        k.email,
        k.ngaySinh,
        k.gioiTinh,
        k.toChuc ? 'Tổ chức' : 'Cá nhân',
        k.congTy,
        k.maSoThue,
        k.diaChi,
        k.khuVuc,
        k.phuongXa,
        k.nhom,
        '',
        k.ghiChu,
      ]),
    )
  return { theoChiNhanh: out, canhBao }
}

export function chuyenNcc(ncc: NguonNcc[]): { theoChiNhanh: Map<string, string[][]>; canhBao: string[] } {
  const canhBao: string[] = []
  const g = theoChiNhanh(
    ncc.filter((k) => k.ten),
    canhBao,
    'NCC',
  )
  const out = new Map<string, string[][]>()
  for (const [cn, ds] of g)
    out.set(
      cn,
      ds.map((k) => [
        k.ma,
        cat(k.ten, 255),
        cat(k.dienThoai, 20),
        k.email,
        k.diaChi,
        k.khuVuc,
        k.phuongXa,
        k.congTy,
        k.maSoThue,
        '',
        k.nhom,
        k.ghiChu,
      ]),
    )
  return { theoChiNhanh: out, canhBao }
}

// ───────────────────────── Ghép chi nhánh ─────────────────────────

export interface ChiNhanhApp {
  id: string
  code: string
  name: string
}

/**
 * Ghép chi nhánh KiotViet ↔ app: theo `ghepTay` (tên KiotViet → tên app) → trùng tên (bỏ dấu) → nếu cả hai bên chỉ có
 * 1 chi nhánh thì ghép luôn → còn lại: `null` (cần tạo mới). Khóa rỗng (không rõ chi nhánh) → chi nhánh đầu tiên của app.
 */
export function ghepChiNhanh(
  nguon: NguonChiNhanh[],
  app: ChiNhanhApp[],
  ghepTay: Record<string, string> = {},
  chiNhanhCu?: string,
): Map<string, ChiNhanhApp | null> {
  const out = new Map<string, ChiNhanhApp | null>()
  const theoTen = new Map(app.map((b) => [chuanTen(b.name), b]))
  const tay = new Map(Object.entries(ghepTay).map(([k, v]) => [chuanTen(k), chuanTen(v)]))
  for (const n of nguon) {
    const t = tay.get(chuanTen(n.ten))
    const hit =
      (t && (theoTen.get(t) ?? app.find((b) => chuanTen(b.code) === t))) ||
      theoTen.get(chuanTen(n.ten)) ||
      (nguon.length === 1 && app.length === 1 ? app[0] : undefined)
    out.set(n.khoa, hit ?? null)
  }
  if (app[0]) out.set('', app[0])
  if (chiNhanhCu) {
    const t = chuanTen(chiNhanhCu)
    const hit = theoTen.get(t) ?? app.find((b) => chuanTen(b.code) === t)
    if (!hit) throw new Error(`--chi-nhanh-cu "${chiNhanhCu}": không thấy chi nhánh này trong app`)
    out.set(KHOA_CN_CU, hit)
  }
  return out
}

/** Khóa đặc biệt trong bảng ghép: chi nhánh app nhận khách / NCC của chi nhánh KiotViet đã ngừng (KV-046). */
export const KHOA_CN_CU = '*cu'

/**
 * Chi nhánh app cho một khóa chi nhánh KiotViet (KV-046):
 * - khóa có trong danh sách chi nhánh KiotViet → chi nhánh đã ghép (null = chưa có, sẽ tạo / bỏ qua);
 * - khóa rỗng (file không ghi chi nhánh) → chi nhánh đầu tiên của app;
 * - khóa lạ (chi nhánh KiotViet đã ngừng, không còn trong danh sách) → chi nhánh theo `--chi-nhanh-cu`, không có thì null
 *   (KHÔNG tự dồn vào chi nhánh đầu tiên nữa).
 */
export function chonChiNhanh(ghep: Map<string, ChiNhanhApp | null>, khoa: string): ChiNhanhApp | null {
  if (ghep.has(khoa) && khoa !== KHOA_CN_CU) return ghep.get(khoa) ?? null
  if (khoa === '') return ghep.get('') ?? null
  return ghep.get(KHOA_CN_CU) ?? null
}

export interface NhomChiNhanhCu {
  khoa: string
  khach: number
  ncc: number
  /** Tổng nợ khách cần thu (chuỗi, đồng). */
  noKhach: string
  /** Tổng nợ phải trả NCC (chuỗi, đồng). */
  noNcc: string
}

/** Khách / NCC thuộc chi nhánh KiotViet không còn trong danh sách chi nhánh (đã ngừng), gom theo khóa chi nhánh cũ. */
export function doiTacChiNhanhCu(nguon: Pick<DuLieuNguon, 'chiNhanh' | 'khach' | 'ncc'>): NhomChiNhanhCu[] {
  const biet = new Set(nguon.chiNhanh.map((x) => x.khoa))
  const out = new Map<string, { khach: number; ncc: number; noKhach: string[]; noNcc: string[] }>()
  const lay = (k: string) => {
    const g = out.get(k) ?? { khach: 0, ncc: 0, noKhach: [], noNcc: [] }
    out.set(k, g)
    return g
  }
  for (const x of nguon.khach)
    if (x.chiNhanh && !biet.has(x.chiNhanh)) {
      const g = lay(x.chiNhanh)
      g.khach++
      g.noKhach.push(x.no || '0')
    }
  for (const x of nguon.ncc)
    if (x.chiNhanh && !biet.has(x.chiNhanh)) {
      const g = lay(x.chiNhanh)
      g.ncc++
      g.noNcc.push(x.no || '0')
    }
  return [...out].map(([khoa, g]) => ({
    khoa,
    khach: g.khach,
    ncc: g.ncc,
    noKhach: congSo(g.noKhach, 0),
    noNcc: congSo(g.noNcc, 0),
  }))
}

// ───────────────────────── Excel ─────────────────────────

export async function taoXlsx(cot: readonly string[], dong: string[][], ten = 'Dữ liệu'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(ten)
  ws.addRow([...cot])
  ws.getRow(1).font = { bold: true }
  // Ghi mọi ô dạng chữ để Excel không tự đổi mã vạch / SĐT thành số (mất số 0 đầu).
  for (const d of dong) ws.addRow(d.map((x) => x ?? ''))
  ws.columns.forEach((c) => {
    c.width = 18
    c.numFmt = '@'
  })
  return Buffer.from(await wb.xlsx.writeBuffer())
}

/** Tóm tắt số lượng nguồn — in ra trước khi nhập. */
/** Tên nhóm khách cần có trong app (KV-050): nhóm KiotViet + nhóm ghi ở từng khách, bỏ trùng (không phân biệt hoa thường). */
export function nhomKhachCanTao(nguon: Pick<DuLieuNguon, 'khach' | 'nhomKhach'>, daCo: string[]): string[] {
  // So như app (lower(name)) để không tạo nhóm trùng tên.
  const thuong = (x: string) => x.trim().toLowerCase()
  const co = new Set(daCo.map(thuong))
  const out: string[] = []
  const ten = [
    ...(nguon.nhomKhach ?? []),
    ...nguon.khach.flatMap((k) => k.nhom.split(',').map((x) => x.trim())),
  ]
  for (const t0 of ten) {
    const t = t0.trim().slice(0, 100)
    if (!t || co.has(thuong(t))) continue
    co.add(thuong(t))
    out.push(t)
  }
  return out
}

export function tomTatNguon(d: DuLieuNguon) {
  return {
    chiNhanh: d.chiNhanh.length,
    hangHoa: d.hang.length,
    khachHang: d.khach.length,
    nhaCungCap: d.ncc.length,
  }
}
