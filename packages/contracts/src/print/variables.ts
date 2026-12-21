/**
 * Danh sách biến mẫu in (hiện ở màn hình sửa mẫu) + dữ liệu mẫu để "Xem trước".
 */
import type { PrintData } from './render'
import type { PrintDocType } from './templates'

export interface PrintVariable {
  key: string
  label: string
  /** Biến của từng dòng (dùng trong khối {Lap_…}). */
  list?: string
}

const COMMON: PrintVariable[] = [
  { key: 'Ten_Cua_Hang', label: 'Tên cửa hàng' },
  { key: 'Ten_Chi_Nhanh', label: 'Tên chi nhánh' },
  { key: 'Dia_Chi_Chi_Nhanh', label: 'Địa chỉ chi nhánh' },
  { key: 'Dien_Thoai_Chi_Nhanh', label: 'Điện thoại chi nhánh' },
  { key: 'Ma_Chung_Tu', label: 'Mã chứng từ' },
  { key: 'Ngay_Thang_Nam', label: 'Ngày giờ chứng từ' },
  { key: 'Ngay_In', label: 'Ngày giờ in' },
  { key: 'Nguoi_Lap', label: 'Người lập' },
  { key: 'Ghi_Chu', label: 'Ghi chú' },
]
const LINE: PrintVariable[] = [
  { key: 'STT', label: 'Số thứ tự', list: 'Dong' },
  { key: 'Ma_Hang', label: 'Mã hàng', list: 'Dong' },
  { key: 'Ten_Hang', label: 'Tên hàng', list: 'Dong' },
  { key: 'Don_Vi', label: 'Đơn vị tính', list: 'Dong' },
  { key: 'So_Luong', label: 'Số lượng', list: 'Dong' },
  { key: 'Don_Gia', label: 'Đơn giá', list: 'Dong' },
  { key: 'Thanh_Tien', label: 'Thành tiền', list: 'Dong' },
]
const v = (key: string, label: string): PrintVariable => ({ key, label })
const l = (key: string, label: string, list = 'Dong'): PrintVariable => ({ key, label, list })

export const PRINT_VARIABLES: Record<PrintDocType, PrintVariable[]> = {
  HD: [
    ...COMMON,
    v('Tieu_De', 'Tiêu đề (HÓA ĐƠN BÁN HÀNG / IN LẠI)'),
    v('Khach_Hang', 'Tên khách (trống = "Khách lẻ")'),
    v('Ma_Khach_Hang', 'Mã khách'),
    v('Dien_Thoai_Khach', 'Điện thoại khách'),
    v('Dia_Chi_Khach', 'Địa chỉ khách'),
    v('Thu_Ngan', 'Thu ngân'),
    v('Nguoi_Ban', 'Người bán'),
    v('Nguoi_Ban_Khac', 'Người bán (chỉ khi khác thu ngân)'),
    v('Tong_Tien_Hang', 'Tổng tiền hàng'),
    v('Giam_Gia', 'Giảm giá (dòng + hóa đơn)'),
    v('Thu_Khac', 'Thu khác'),
    v('Nhan_Thue', 'Nhãn dòng thuế'),
    v('Thue_GTGT', 'Tiền thuế GTGT'),
    v('Lam_Tron', 'Làm tròn tiền mặt'),
    v('Khach_Can_Tra', 'Khách cần trả'),
    v('Khach_Da_Tra', 'Khách đã trả'),
    v('Tien_Khach_Dua', 'Khách đưa (tiền mặt)'),
    v('Tien_Thua', 'Tiền thừa'),
    v('Con_No', 'Còn nợ'),
    v('Tong_Tien_Bang_Chu', 'Khách cần trả bằng chữ'),
    ...LINE,
    l('Giam_Gia_Dong', 'Giảm giá dòng'),
    l('Phuong_Thuc', 'Phương thức thanh toán', 'Thanh_Toan'),
    l('So_Tien', 'Số tiền thanh toán', 'Thanh_Toan'),
  ],
  DH: [
    ...COMMON,
    v('Khach_Hang', 'Khách hàng'),
    v('Ma_Khach_Hang', 'Mã khách'),
    v('Nguoi_Nhan', 'Người nhận'),
    v('Dien_Thoai_Nhan', 'Điện thoại người nhận'),
    v('Dia_Chi_Giao', 'Địa chỉ giao hàng'),
    v('Ngay_Hen_Giao', 'Ngày hẹn giao'),
    v('Tong_Tien_Hang', 'Tổng tiền hàng'),
    v('Giam_Gia', 'Giảm giá (dòng + phiếu)'),
    v('Khach_Can_Tra', 'Khách cần trả'),
    v('Tien_Coc', 'Tiền đã đặt cọc'),
    v('Con_Phai_Tra', 'Còn phải trả'),
    v('Tong_Tien_Bang_Chu', 'Khách cần trả bằng chữ'),
    ...LINE,
    l('Giam_Gia_Dong', 'Giảm giá dòng'),
  ],
  TH: [
    ...COMMON,
    v('Ma_Hoa_Don', 'Mã hóa đơn gốc'),
    v('Khach_Hang', 'Khách hàng'),
    v('Tong_Tien_Hang', 'Tổng tiền hàng trả'),
    v('Phi_Tra_Hang', 'Phí trả hàng'),
    v('Giam_Gia', 'Giảm giá'),
    v('Can_Tra_Khach', 'Cần trả khách'),
    v('Da_Tra_Khach', 'Đã trả khách'),
    v('Tong_Tien_Bang_Chu', 'Cần trả khách bằng chữ'),
    ...LINE,
  ],
  PN: [
    ...COMMON,
    v('Nha_Cung_Cap', 'Nhà cung cấp'),
    v('Kho', 'Kho nhập'),
    v('Tong_Tien_Hang', 'Tổng tiền hàng'),
    v('Giam_Gia', 'Giảm giá'),
    v('Chi_Phi_Nhap', 'Chi phí nhập'),
    v('Can_Tra_NCC', 'Cần trả NCC'),
    v('Da_Tra_NCC', 'Đã trả NCC'),
    v('Con_No', 'Còn nợ'),
    v('Tong_Tien_Bang_Chu', 'Cần trả bằng chữ'),
    ...LINE,
    l('Giam_Gia_Dong', 'Giảm giá dòng'),
  ],
  DHN: [
    ...COMMON,
    v('Nha_Cung_Cap', 'Nhà cung cấp'),
    v('Dien_Thoai_NCC', 'Điện thoại NCC'),
    v('Ngay_Du_Kien', 'Ngày dự kiến nhập'),
    v('Trang_Thai', 'Trạng thái'),
    v('Tong_Tien_Hang', 'Tổng tiền hàng'),
    v('Giam_Gia', 'Giảm giá'),
    v('Chi_Phi_Nhap', 'Chi phí nhập'),
    v('Can_Tra_NCC', 'Cần trả NCC'),
    v('Da_Tra_NCC', 'Đã trả trước NCC'),
    v('Tong_Tien_Bang_Chu', 'Cần trả bằng chữ'),
    ...LINE,
    l('Giam_Gia_Dong', 'Giảm giá dòng'),
  ],
  THN: [
    ...COMMON,
    v('Nha_Cung_Cap', 'Nhà cung cấp'),
    v('Kho', 'Kho xuất'),
    v('Tong_Tien_Hang', 'Tổng tiền hàng trả'),
    v('Can_Tra_NCC', 'NCC cần trả'),
    v('Da_Tra_NCC', 'NCC đã trả'),
    v('Tong_Tien_Bang_Chu', 'Bằng chữ'),
    ...LINE,
  ],
  CH: [
    ...COMMON,
    v('Kho_Chuyen', 'Chi nhánh / kho chuyển'),
    v('Kho_Nhan', 'Chi nhánh / kho nhận'),
    v('Ngay_Nhan', 'Ngày nhận'),
    v('Trang_Thai', 'Trạng thái'),
    v('Tong_So_Luong', 'Tổng số lượng'),
    v('Tong_Gia_Tri', 'Tổng giá trị'),
    v('Bao_Lech', 'Nội dung báo lệch'),
    ...LINE,
  ],
  KK: [
    ...COMMON,
    v('Kho', 'Kho'),
    v('Trang_Thai', 'Trạng thái'),
    v('Ngay_Can_Bang', 'Ngày cân bằng'),
    v('Tong_Thuc_Te', 'Tổng thực tế'),
    v('Tong_Lech_Tang', 'Tổng lệch tăng'),
    v('Tong_Lech_Giam', 'Tổng lệch giảm'),
    v('Tong_Lech', 'Tổng chênh lệch'),
    ...LINE.filter((x) => !['Don_Gia', 'Thanh_Tien', 'So_Luong'].includes(x.key)),
    l('Ton_Kho', 'Tồn lúc đếm'),
    l('Thuc_Te', 'Thực tế'),
    l('SL_Lech', 'SL lệch'),
    l('Gia_Tri_Lech', 'Giá trị lệch'),
  ],
  XH: [
    ...COMMON,
    v('Kho', 'Kho'),
    v('Ly_Do', 'Lý do'),
    v('Tong_So_Luong', 'Tổng SL'),
    v('Tong_Gia_Tri', 'Tổng giá trị'),
    ...LINE,
  ],
  XD: [
    ...COMMON,
    v('Kho', 'Kho'),
    v('Ly_Do', 'Loại xuất'),
    v('Tong_So_Luong', 'Tổng SL'),
    v('Tong_Gia_Tri', 'Tổng giá trị'),
    ...LINE,
  ],
  PT: [
    ...COMMON,
    v('Nguoi_Nop_Nhan', 'Người nộp'),
    v('Loai_Thu_Chi', 'Loại thu'),
    v('Quy', 'Quỹ'),
    v('Phuong_Thuc', 'Phương thức'),
    v('Chung_Tu_Goc', 'Chứng từ gốc'),
    v('So_Tien', 'Số tiền'),
    v('Tong_Tien_Bang_Chu', 'Số tiền bằng chữ'),
  ],
  PC: [
    ...COMMON,
    v('Nguoi_Nop_Nhan', 'Người nhận'),
    v('Loai_Thu_Chi', 'Loại chi'),
    v('Quy', 'Quỹ'),
    v('Phuong_Thuc', 'Phương thức'),
    v('Chung_Tu_Goc', 'Chứng từ gốc'),
    v('So_Tien', 'Số tiền'),
    v('Tong_Tien_Bang_Chu', 'Số tiền bằng chữ'),
  ],
  KC: [
    ...COMMON,
    v('Nhan_Vien', 'Nhân viên'),
    v('Gio_Mo_Ca', 'Giờ mở ca'),
    v('Gio_Ket_Ca', 'Giờ kết ca'),
    v('So_Hoa_Don', 'Số hóa đơn'),
    v('Doanh_Thu', 'Doanh thu'),
    v('Ban_No', 'Bán nợ'),
    v('So_Phieu_Tra', 'Số phiếu trả'),
    v('Tien_Tra_Hang', 'Tiền trả hàng'),
    v('Tien_Dau_Ca', 'Tiền đầu ca'),
    v('Thu_Tien_Mat', 'Thu tiền mặt'),
    v('Chi_Tien_Mat', 'Chi tiền mặt'),
    v('Tien_Mat_Du_Kien', 'Tiền mặt dự kiến'),
    v('Tien_Mat_Thuc_Te', 'Tiền mặt thực tế'),
    v('Chenh_Lech', 'Chênh lệch'),
    v('Ly_Do_Chenh_Lech', 'Lý do chênh lệch'),
    v('Huy_Sau_Ket_Ca', 'Chứng từ bị hủy sau khi đóng ca'),
    l('Loai', 'Loại (Bán hàng / Trả hàng / Thu / Chi)', 'Tong_Ca'),
    l('Phuong_Thuc', 'Phương thức', 'Tong_Ca'),
    l('So_Tien', 'Số tiền', 'Tong_Ca'),
    l('Menh_Gia', 'Mệnh giá', 'Menh_Gia'),
    l('So_To', 'Số tờ', 'Menh_Gia'),
    l('Thanh_Tien', 'Thành tiền', 'Menh_Gia'),
  ],
  TEM: [
    v('Ten_Cua_Hang', 'Tên cửa hàng'),
    l('Ten_Hang', 'Tên hàng'),
    l('Ma_Hang', 'Mã hàng'),
    l('Ma_Vach', 'Mã vạch (chữ số)'),
    l('Ma_Vach_SVG', 'Hình mã vạch'),
    l('Gia_Ban', 'Giá bán'),
    l('Don_Vi', 'Đơn vị tính'),
  ],
}

const SHOP = {
  Ten_Cua_Hang: 'Cửa hàng Demo',
  Ten_Chi_Nhanh: 'Chi nhánh 1',
  Dia_Chi_Chi_Nhanh: '12 Lê Lợi, Q.1',
  Dien_Thoai_Chi_Nhanh: '0901 234 567',
  Ma_Chung_Tu: 'XX000123',
  Ngay_Thang_Nam: '01/12/2026 09:30',
  Ngay_In: '01/12/2026 09:31',
  Nguoi_Lap: 'Thu ngân 1',
  Ghi_Chu: '',
}
const LINES = [
  {
    Ma_Hang: 'SP000001',
    Ten_Hang: 'Nước suối 500ml',
    Don_Vi: 'Chai',
    So_Luong: '2',
    Don_Gia: '5.000',
    Giam_Gia_Dong: '',
    Thanh_Tien: '10.000',
  },
  {
    Ma_Hang: 'SP000002',
    Ten_Hang: 'Mì gói',
    Don_Vi: 'Gói',
    So_Luong: '5',
    Don_Gia: '4.000',
    Giam_Gia_Dong: '1.000',
    Thanh_Tien: '19.000',
  },
]

/** Dữ liệu giả để xem trước mẫu khi sửa. */
export function samplePrintData(docType: PrintDocType): PrintData {
  const base = { ...SHOP }
  switch (docType) {
    case 'HD':
      return {
        vars: {
          ...base,
          Ma_Chung_Tu: 'HD000123',
          Tieu_De: 'HÓA ĐƠN BÁN HÀNG',
          Khach_Hang: 'Khách lẻ',
          Thu_Ngan: 'Thu ngân 1',
          Nguoi_Ban: 'Thu ngân 1',
          Tong_Tien_Hang: '30.000',
          Giam_Gia: '1.000',
          Khach_Can_Tra: '29.000',
          Khach_Da_Tra: '29.000',
          Tien_Khach_Dua: '50.000',
          Tien_Thua: '21.000',
          Tong_Tien_Bang_Chu: 'Hai mươi chín nghìn đồng',
        },
        lists: { Dong: LINES, Thanh_Toan: [{ Phuong_Thuc: 'Tiền mặt', So_Tien: '29.000' }] },
      }
    case 'KC':
      return {
        vars: {
          ...base,
          Ma_Chung_Tu: 'KC000012',
          Nhan_Vien: 'Thu ngân 1',
          Gio_Mo_Ca: '01/12/2026 07:00',
          Gio_Ket_Ca: '01/12/2026 15:00',
          So_Hoa_Don: '42',
          Doanh_Thu: '3.250.000',
          Tien_Dau_Ca: '500.000',
          Thu_Tien_Mat: '2.900.000',
          Chi_Tien_Mat: '50.000',
          Tien_Mat_Du_Kien: '3.350.000',
          Tien_Mat_Thuc_Te: '3.348.000',
          Chenh_Lech: '-2.000',
          So_Menh_Gia: '2',
        },
        lists: {
          Tong_Ca: [
            { Loai: 'Bán hàng', Phuong_Thuc: 'Tiền mặt', So_Tien: '2.900.000' },
            { Loai: 'Bán hàng', Phuong_Thuc: 'Chuyển khoản', So_Tien: '350.000' },
          ],
          Menh_Gia: [
            { Menh_Gia: '500.000', So_To: '6', Thanh_Tien: '3.000.000' },
            { Menh_Gia: '2.000', So_To: '174', Thanh_Tien: '348.000' },
          ],
        },
      }
    case 'TEM':
      return {
        vars: { Ten_Cua_Hang: SHOP.Ten_Cua_Hang },
        lists: {
          Dong: [
            {
              Ten_Hang: 'Nước suối 500ml',
              Ma_Hang: 'SP000001',
              Ma_Vach: '8934567000017',
              Gia_Ban: '5.000',
              Don_Vi: 'Chai',
            },
          ],
        },
      }
    default:
      return {
        vars: {
          ...base,
          Khach_Hang: 'Nguyễn Văn A',
          Nguoi_Nhan: 'Nguyễn Văn A',
          Dien_Thoai_Nhan: '0901 234 567',
          Dia_Chi_Giao: '12 Lê Lợi, Q.1',
          Ngay_Hen_Giao: '03/12/2026',
          Khach_Can_Tra: '29.000',
          Tien_Coc: '10.000',
          Con_Phai_Tra: '19.000',
          Nha_Cung_Cap: 'NCC Demo',
          Kho: 'Kho chính',
          Kho_Chuyen: 'Chi nhánh 1 — Kho chính',
          Kho_Nhan: 'Chi nhánh 2 — Kho chính',
          Tong_Tien_Hang: '29.000',
          Tong_So_Luong: '7',
          Tong_Gia_Tri: '29.000',
          So_Tien: '29.000',
          Nguoi_Nop_Nhan: 'Nguyễn Văn A',
          Loai_Thu_Chi: 'Thu khác',
          Quy: 'Tiền mặt',
          Phuong_Thuc: 'Tiền mặt',
          Tong_Tien_Bang_Chu: 'Hai mươi chín nghìn đồng',
        },
        lists: {
          Dong: LINES.map((x) => ({
            ...x,
            Ton_Kho: '10',
            Thuc_Te: '9',
            SL_Lech: '-1',
            Gia_Tri_Lech: '-4.000',
          })),
        },
      }
  }
}
