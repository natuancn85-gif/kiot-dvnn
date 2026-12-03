/**
 * KV-071 (CR-034): chuyển tài khoản người dùng KiotViet sang app.
 * Public API của KiotViet chỉ trả tên đăng nhập / tên / SĐT / email — không có vai trò, chi nhánh, mật khẩu. Nên công cụ tạo tài khoản
 * ở trạng thái **ngừng hoạt động**, mật khẩu ngẫu nhiên không ai biết, vai trò + chi nhánh mặc định (`--vai-tro-nguoi-dung`,
 * `--chi-nhanh-nguoi-dung`). Chủ cửa hàng mở Thiết lập › Người dùng: gán chi nhánh + vai trò, đặt mật khẩu, bấm "Cho hoạt động".
 */
import { randomBytes } from 'node:crypto'
import type { NguonNguoiDung } from './mo-hinh'

/** Tên đăng nhập app nhận: 3–50 ký tự chữ, số, . _ - (giống CreateUserDto). */
const TEN_HOP_LE = /^[A-Za-z0-9._-]{3,50}$/

/** "+84 987 663 843" → "0987663843"; không hợp lệ → rỗng. */
export function chuanSdt(s: string): string {
  let x = s.replace(/[^\d+]/g, '')
  if (x.startsWith('+84')) x = '0' + x.slice(3)
  else if (x.startsWith('84') && x.length === 11) x = '0' + x.slice(2)
  return /^0\d{8,10}$/.test(x) ? x : ''
}

export interface NguoiDungCanTao {
  tenDangNhap: string
  ten: string
  dienThoai: string
  email: string
}

/** Người dùng KiotViet chưa có trong app (so tên đăng nhập không phân biệt hoa thường). Tên không hợp lệ → báo, bỏ qua. */
export function nguoiDungCanTao(
  nguon: NguonNguoiDung[],
  daCo: string[],
): { tao: NguoiDungCanTao[]; boQua: string[] } {
  const co = new Set(daCo.map((x) => x.toLowerCase()))
  const tao: NguoiDungCanTao[] = []
  const boQua: string[] = []
  for (const u of nguon) {
    const ten = u.tenDangNhap.trim()
    if (co.has(ten.toLowerCase())) continue
    if (!TEN_HOP_LE.test(ten)) {
      boQua.push(`Tên đăng nhập "${ten}" có ký tự app không nhận — tạo tay trong Thiết lập › Người dùng`)
      continue
    }
    co.add(ten.toLowerCase())
    tao.push({
      tenDangNhap: ten,
      ten: (u.ten || ten).slice(0, 100),
      dienThoai: chuanSdt(u.dienThoai),
      email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email) ? u.email : '',
    })
  }
  return { tao, boQua }
}

/** Mật khẩu tạm không ai biết — chủ cửa hàng đặt mật khẩu mới trước khi cho tài khoản hoạt động. */
export const matKhauTam = () => randomBytes(24).toString('base64url')
