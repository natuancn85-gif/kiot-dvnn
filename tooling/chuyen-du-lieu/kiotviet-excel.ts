/**
 * Đọc các file Excel xuất từ KiotViet (nút "Xuất file" ở Hàng hóa / Khách hàng / Nhà cung cấp).
 * Tự nhận loại file theo dòng tiêu đề; tên cột so khớp không phân biệt dấu / hoa thường, chấp nhận vài cách viết.
 *
 * Tồn kho: file hàng hóa của KiotViet chỉ có cột "Tồn kho" của chi nhánh đang chọn lúc xuất. Tên chi nhánh lấy theo thứ tự:
 * phần sau dấu "@" trong tên file (vd `hang-hoa@Chi nhanh 2.xlsx`) → tham số `chiNhanhTonKho` → chi nhánh đầu tiên của app.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import ExcelJS from 'exceljs'
import {
  chuanNgay,
  chuanSo,
  chuanTen,
  type DuLieuNguon,
  type NguonChiNhanh,
  type NguonHang,
  type NguonKhach,
  type NguonNcc,
} from './mo-hinh'

const o = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return o(v.result as ExcelJS.CellValue)
    if ('richText' in v)
      return v.richText
        .map((t) => t.text)
        .join('')
        .trim()
    if ('text' in v) return String(v.text).trim()
  }
  return String(v).trim()
}

/** Các cách KiotViet (qua nhiều phiên bản) đặt tên cột. Khóa = trường của mô hình. */
const COT_HANG: Record<string, string[]> = {
  loai: ['Loại hàng'],
  nhom: ['Nhóm hàng(3 Cấp)', 'Nhóm hàng (3 cấp)', 'Nhóm hàng'],
  ma: ['Mã hàng'],
  maVach: ['Mã vạch'],
  ten: ['Tên hàng', 'Tên hàng hóa'],
  thuongHieu: ['Thương hiệu'],
  giaBan: ['Giá bán'],
  giaVon: ['Giá vốn'],
  ton: ['Tồn kho'],
  tonMin: ['Tồn nhỏ nhất', 'Định mức tồn ít nhất', 'Tồn ít nhất'],
  tonMax: ['Tồn lớn nhất', 'Định mức tồn nhiều nhất', 'Tồn nhiều nhất'],
  dvt: ['ĐVT', 'Đơn vị tính'],
  maCoBan: ['Mã ĐVT Cơ bản', 'Mã HH ĐVT cơ bản', 'Mã hàng ĐVT cơ bản'],
  heSo: ['Quy đổi', 'Hệ số quy đổi'],
  dangKinhDoanh: ['Đang kinh doanh'],
  duocBan: ['Được bán trực tiếp'],
  moTa: ['Mô tả'],
}
const COT_KHACH: Record<string, string[]> = {
  loai: ['Loại khách', 'Loại khách hàng'],
  chiNhanh: ['Chi nhánh tạo', 'Chi nhánh'],
  ma: ['Mã khách hàng'],
  ten: ['Tên khách hàng'],
  dienThoai: ['Điện thoại'],
  diaChi: ['Địa chỉ'],
  khuVuc: ['Khu vực giao hàng', 'Khu vực'],
  phuongXa: ['Phường/Xã', 'Phường xã'],
  congTy: ['Công ty', 'Tên công ty'],
  maSoThue: ['Mã số thuế'],
  ngaySinh: ['Ngày sinh'],
  gioiTinh: ['Giới tính'],
  email: ['Email'],
  nhom: ['Nhóm khách hàng', 'Nhóm khách'],
  ghiChu: ['Ghi chú'],
  no: ['Nợ cần thu hiện tại', 'Nợ hiện tại', 'Nợ cần thu'],
  diem: ['Điểm hiện tại', 'Tổng điểm'],
}
const COT_NCC: Record<string, string[]> = {
  ma: ['Mã nhà cung cấp', 'Mã NCC'],
  ten: ['Tên nhà cung cấp', 'Tên NCC'],
  chiNhanh: ['Chi nhánh tạo', 'Chi nhánh'],
  email: ['Email'],
  dienThoai: ['Điện thoại'],
  diaChi: ['Địa chỉ'],
  khuVuc: ['Khu vực'],
  phuongXa: ['Phường/Xã', 'Phường xã'],
  congTy: ['Công ty', 'Tên công ty'],
  maSoThue: ['Mã số thuế'],
  nhom: ['Nhóm nhà cung cấp', 'Nhóm NCC'],
  ghiChu: ['Ghi chú'],
  no: ['Nợ cần trả hiện tại', 'Nợ hiện tại', 'Nợ cần trả'],
}

type Loai = 'hang' | 'khach' | 'ncc'

interface Bang {
  loai: Loai
  file: string
  rows: Record<string, string>[]
}

function timDongTieuDe(ws: ExcelJS.Worksheet): { row: number; cols: string[] } | null {
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const cols = (ws.getRow(r).values as ExcelJS.CellValue[]).slice(1).map((v) => chuanTen(o(v)))
    if (
      cols.some((c) => c === 'ma hang' || c === 'ma khach hang' || c === 'ma nha cung cap' || c === 'ma ncc')
    )
      return { row: r, cols }
  }
  return null
}

export async function docBang(file: string, buf: Buffer): Promise<Bang | null> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer)
  } catch {
    throw new Error(
      `${basename(file)}: không phải file Excel .xlsx (nếu là .xls, mở bằng Excel rồi "Lưu thành" .xlsx)`,
    )
  }
  for (const ws of wb.worksheets) {
    const h = timDongTieuDe(ws)
    if (!h) continue
    const loai: Loai = h.cols.includes('ma khach hang')
      ? 'khach'
      : h.cols.includes('ma hang')
        ? 'hang'
        : 'ncc'
    const map = loai === 'hang' ? COT_HANG : loai === 'khach' ? COT_KHACH : COT_NCC
    const idx: Record<string, number> = {}
    for (const [k, names] of Object.entries(map)) {
      for (const n of names) {
        const i = h.cols.indexOf(chuanTen(n))
        if (i >= 0) {
          idx[k] = i + 1
          break
        }
      }
    }
    const rows: Record<string, string>[] = []
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n <= h.row) return
      const rec: Record<string, string> = {}
      for (const [k, i] of Object.entries(idx)) rec[k] = o(r.getCell(i).value)
      if (Object.values(rec).some(Boolean)) rows.push(rec)
    })
    return { loai, file, rows }
  }
  return null
}

export async function docKiotVietExcel(thuMuc: string, chiNhanhTonKho?: string): Promise<DuLieuNguon> {
  const files = readdirSync(thuMuc)
    .filter((f) => /\.xlsx$/i.test(f) && !f.startsWith('~$'))
    .sort()
  if (!files.length) throw new Error(`Thư mục ${thuMuc} không có file .xlsx nào`)
  const canhBao: string[] = []
  const chiNhanh = new Map<string, NguonChiNhanh>()
  const themCN = (ten: string) => {
    const t = ten.trim()
    if (t && !chiNhanh.has(chuanTen(t)))
      chiNhanh.set(chuanTen(t), { khoa: chuanTen(t), ten: t, dienThoai: '', diaChi: '' })
    return t ? chuanTen(t) : ''
  }
  const hangTheoMa = new Map<string, NguonHang>()
  const khach: NguonKhach[] = []
  const ncc: NguonNcc[] = []
  for (const f of files) {
    const b = await docBang(f, readFileSync(join(thuMuc, f)))
    if (!b) {
      canhBao.push(
        `${f}: không nhận ra loại file (không có cột Mã hàng / Mã khách hàng / Mã nhà cung cấp) — bỏ qua`,
      )
      continue
    }
    if (b.loai === 'hang') {
      const tenFile = basename(f, extname(f))
      const cn = themCN(tenFile.includes('@') ? tenFile.split('@').pop()! : (chiNhanhTonKho ?? ''))
      for (const r of b.rows) {
        if (!r.ma && !r.ten) continue
        const tonKey = (r.ma ?? '').toLowerCase()
        const ton =
          r.ton !== undefined
            ? { chiNhanh: cn, soLuong: chuanSo(r.ton, 3) || '0', giaVon: chuanSo(r.giaVon, 6) || '0' }
            : null
        const cu = hangTheoMa.get(tonKey)
        if (cu) {
          // Cùng mã ở file chi nhánh khác: chỉ thêm tồn kho.
          if (ton) cu.ton.push(ton)
          continue
        }
        const loai = /combo|đóng gói|dong goi/i.test(r.loai ?? '')
          ? 'COMBO'
          : /dịch vụ|dich vu/i.test(r.loai ?? '')
            ? 'SERVICE'
            : 'GOODS'
        hangTheoMa.set(tonKey, {
          ma: r.ma ?? '',
          maVach: r.maVach ?? '',
          ten: r.ten ?? '',
          nhom: (r.nhom ?? '')
            .split('>>')
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join('>>'),
          thuongHieu: r.thuongHieu ?? '',
          loai,
          dvt: r.dvt ?? '',
          giaBan: chuanSo(r.giaBan, 0) || '0',
          tonMin: chuanSo(r.tonMin, 3),
          tonMax: chuanSo(r.tonMax, 3),
          moTa: r.moTa ?? '',
          dangKinhDoanh: !/^(0|không|khong|false|ngừng)/i.test(r.dangKinhDoanh ?? '1'),
          maCoBan: r.maCoBan ?? '',
          heSo: r.maCoBan ? chuanSo(r.heSo, 4) : '',
          ton: ton ? [ton] : [],
        })
      }
    } else if (b.loai === 'khach') {
      for (const r of b.rows) {
        if (!r.ten && !r.ma) continue
        const gt = chuanTen(r.gioiTinh ?? '')
        khach.push({
          ma: r.ma ?? '',
          ten: r.ten ?? '',
          dienThoai: r.dienThoai ?? '',
          email: r.email ?? '',
          ngaySinh: chuanNgay(r.ngaySinh),
          gioiTinh: gt === 'nam' ? 'Nam' : gt === 'nu' ? 'Nữ' : '',
          toChuc: /công ty|cong ty|tổ chức|to chuc/i.test(r.loai ?? ''),
          congTy: r.congTy ?? '',
          maSoThue: r.maSoThue ?? '',
          diaChi: r.diaChi ?? '',
          khuVuc: r.khuVuc ?? '',
          phuongXa: r.phuongXa ?? '',
          nhom: (r.nhom ?? '')
            .split(/[|,]/)
            .map((x) => x.trim())
            .filter(Boolean)
            .join(', '),
          ghiChu: r.ghiChu ?? '',
          no: chuanSo(r.no, 0) || '0',
          diem: chuanSo(r.diem, 0),
          chiNhanh: themCN(r.chiNhanh ?? ''),
        })
      }
    } else {
      for (const r of b.rows) {
        if (!r.ten && !r.ma) continue
        ncc.push({
          ma: r.ma ?? '',
          ten: r.ten ?? '',
          dienThoai: r.dienThoai ?? '',
          email: r.email ?? '',
          diaChi: r.diaChi ?? '',
          khuVuc: r.khuVuc ?? '',
          phuongXa: r.phuongXa ?? '',
          congTy: r.congTy ?? '',
          maSoThue: r.maSoThue ?? '',
          nhom: (r.nhom ?? '').split(/[|,]/)[0]?.trim() ?? '',
          ghiChu: r.ghiChu ?? '',
          no: chuanSo(r.no, 0) || '0',
          chiNhanh: themCN(r.chiNhanh ?? ''),
        })
      }
    }
  }
  return { chiNhanh: [...chiNhanh.values()], hang: [...hangTheoMa.values()], khach, ncc, canhBao }
}
