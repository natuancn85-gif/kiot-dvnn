/**
 * Mẫu in chuẩn (S16). Mỗi loại chứng từ có mẫu gốc theo khổ giấy; người dùng sửa thành mẫu riêng theo chi nhánh
 * (bảng print_templates — tối đa 5 mẫu / loại), "Đặt lại" quay về mẫu gốc ở đây.
 * Biến: xem PRINT_VARIABLES. Cú pháp lặp / điều kiện: xem render.ts.
 */

/** Loại mẫu in: mã chứng từ + 'TEM' (tem mã vạch). */
export const PRINT_DOC_TYPES = [
  'HD',
  'DH',
  'TH',
  'PN',
  'DHN',
  'THN',
  'CH',
  'KK',
  'XH',
  'XD',
  'PT',
  'PC',
  'KC',
  'TEM',
] as const
export type PrintDocType = (typeof PRINT_DOC_TYPES)[number]
export const PAPER_SIZES = ['K57', 'K80', 'A5', 'A4', 'LABEL'] as const
export type PaperSize = (typeof PAPER_SIZES)[number]

export const PRINT_DOC_NAMES: Record<PrintDocType, string> = {
  HD: 'Hóa đơn bán hàng',
  DH: 'Phiếu đặt hàng',
  TH: 'Phiếu trả hàng',
  PN: 'Phiếu nhập hàng',
  DHN: 'Phiếu đặt hàng nhập',
  THN: 'Phiếu trả hàng nhập',
  CH: 'Phiếu chuyển hàng',
  KK: 'Phiếu kiểm kho',
  XH: 'Phiếu xuất hủy',
  XD: 'Phiếu xuất dùng nội bộ',
  PT: 'Phiếu thu',
  PC: 'Phiếu chi',
  KC: 'Phiếu bàn giao ca',
  TEM: 'Tem mã vạch',
}

/** Khổ giấy mặc định của mẫu gốc từng loại. */
export const DEFAULT_PAPER: Record<PrintDocType, PaperSize> = {
  HD: 'K80',
  DH: 'A4',
  TH: 'K80',
  PN: 'A4',
  DHN: 'A4',
  THN: 'A4',
  CH: 'A4',
  KK: 'A4',
  XH: 'A4',
  XD: 'A4',
  PT: 'A5',
  PC: 'A5',
  KC: 'K80',
  TEM: 'LABEL',
}

// ───────────── Kiểu dáng ─────────────
const ROLL = (mm: number) => `<style>
@page { size: ${mm}mm auto; margin: 2mm }
body { font: ${mm < 70 ? 11 : 12}px/1.35 Arial, sans-serif; width: ${mm - 6}mm; margin: 0 auto; color: #000 }
h1 { font-size: ${mm < 70 ? 13 : 15}px; text-align: center; margin: 0 0 2px } h2 { font-size: 13px; text-align: center; margin: 4px 0 2px }
.c { text-align: center } .s { font-size: ${mm < 70 ? 10 : 11}px } .r { text-align: right; white-space: nowrap }
table { width: 100%; border-collapse: collapse } td { padding: 1px 0; vertical-align: top }
.b td, .b { font-weight: 700 } .to td { font-size: ${mm < 70 ? 12 : 13}px } hr { border: 0; border-top: 1px dashed #000; margin: 4px 0 }
</style>`
const PAGE = (size: 'A4' | 'A5') => `<style>
@page { size: ${size}; margin: ${size === 'A4' ? '12mm' : '8mm'} }
body { font: ${size === 'A4' ? 13 : 12}px/1.4 Arial, sans-serif; color: #000; margin: 0 }
.head { display: flex; justify-content: space-between; gap: 16px } .head .shop b { font-size: 15px }
h2 { text-align: center; font-size: 18px; margin: 14px 0 2px } .c { text-align: center } .r { text-align: right; white-space: nowrap }
.info { margin: 10px 0; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 16px }
table.lines { width: 100%; border-collapse: collapse; margin: 8px 0 } table.lines th, table.lines td { border: 1px solid #000; padding: 3px 5px }
table.lines th { background: #eee } table.sum { margin-left: auto; min-width: 45% } table.sum td { padding: 2px 6px }
.b, .b td { font-weight: 700 } .sign { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; margin-top: 18px }
.sign i { display: block; font-size: 11px; margin-bottom: 60px }
</style>`

const shopHead = `<div class="head"><div class="shop"><b>{Ten_Cua_Hang}</b><div>Chi nhánh: {Ten_Chi_Nhanh}</div>
{Neu_Dia_Chi_Chi_Nhanh}<div>Địa chỉ: {Dia_Chi_Chi_Nhanh}</div>{Het_Neu_Dia_Chi_Chi_Nhanh}
{Neu_Dien_Thoai_Chi_Nhanh}<div>Điện thoại: {Dien_Thoai_Chi_Nhanh}</div>{Het_Neu_Dien_Thoai_Chi_Nhanh}</div>
<div class="r">Số: <b>{Ma_Chung_Tu}</b><div>{Ngay_Thang_Nam}</div></div></div>`
const rollHead = `<h1>{Ten_Cua_Hang}</h1>
{Neu_Dia_Chi_Chi_Nhanh}<div class="c s">{Dia_Chi_Chi_Nhanh}</div>{Het_Neu_Dia_Chi_Chi_Nhanh}
{Neu_Dien_Thoai_Chi_Nhanh}<div class="c s">ĐT: {Dien_Thoai_Chi_Nhanh}</div>{Het_Neu_Dien_Thoai_Chi_Nhanh}`
const doc = (title: string, style: string, body: string) =>
  `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${title === 'TEM' ? 'Tem mã vạch' : '{Ma_Chung_Tu}'}</title>${style}</head><body>${body}</body></html>`
const signs = (a: string, b: string, c: string) =>
  `<div class="sign"><div><b>${a}</b><i>(Ký, họ tên)</i></div><div><b>${b}</b><i>(Ký, họ tên)</i></div><div><b>${c}</b><i>(Ký, họ tên)</i></div></div>`

// ───────────── Hóa đơn ─────────────
const invoiceRoll = (mm: number) =>
  doc(
    'HD',
    ROLL(mm),
    `${rollHead}
<hr><h2>{Tieu_De}</h2>
<div class="c s">Số: {Ma_Chung_Tu} — {Ngay_Thang_Nam}</div>
<div class="s">Thu ngân: {Thu_Ngan}{Neu_Nguoi_Ban_Khac} · Người bán: {Nguoi_Ban}{Het_Neu_Nguoi_Ban_Khac}</div>
<div class="s">Khách: {Khach_Hang}{Neu_Dien_Thoai_Khach} — {Dien_Thoai_Khach}{Het_Neu_Dien_Thoai_Khach}</div>
<hr><table>{Lap_Dong}<tr><td colspan="2">{Ten_Hang}{Neu_Don_Vi} ({Don_Vi}){Het_Neu_Don_Vi}</td></tr>
<tr><td class="s">{So_Luong} × {Don_Gia}{Neu_Giam_Gia_Dong} − {Giam_Gia_Dong}{Het_Neu_Giam_Gia_Dong}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Dong}</table>
<hr><table>
<tr><td>Tổng tiền hàng</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
{Neu_Thu_Khac}<tr><td>Thu khác</td><td class="r">{Thu_Khac}</td></tr>{Het_Neu_Thu_Khac}
{Neu_Thue_GTGT}<tr><td>{Nhan_Thue}</td><td class="r">{Thue_GTGT}</td></tr>{Het_Neu_Thue_GTGT}
{Neu_Lam_Tron}<tr><td>Làm tròn</td><td class="r">{Lam_Tron}</td></tr>{Het_Neu_Lam_Tron}
<tr class="b to"><td>Khách cần trả</td><td class="r">{Khach_Can_Tra}</td></tr>
{Lap_Thanh_Toan}<tr><td>{Phuong_Thuc}</td><td class="r">{So_Tien}</td></tr>{Het_Lap_Thanh_Toan}
{Neu_Tien_Khach_Dua}<tr><td>Khách đưa (tiền mặt)</td><td class="r">{Tien_Khach_Dua}</td></tr>{Het_Neu_Tien_Khach_Dua}
{Neu_Tien_Thua}<tr><td>Tiền thừa trả khách</td><td class="r">{Tien_Thua}</td></tr>{Het_Neu_Tien_Thua}
{Neu_Con_No}<tr class="b"><td>Còn nợ</td><td class="r">{Con_No}</td></tr>{Het_Neu_Con_No}
</table><hr><div class="c">Cảm ơn quý khách!</div>`,
  )

const invoiceA4 = doc(
  'HD',
  PAGE('A4'),
  `${shopHead}
<h2>{Tieu_De}</h2>
<div class="info"><div>Khách hàng: <b>{Khach_Hang}</b></div><div>Mã khách: {Ma_Khach_Hang}</div>
<div>Điện thoại: {Dien_Thoai_Khach}</div><div>Địa chỉ: {Dia_Chi_Khach}</div>
<div>Người bán: {Nguoi_Ban}</div><div>Thu ngân: {Thu_Ngan}</div></div>
<table class="lines"><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th><th>Giảm giá</th><th>Thành tiền</th></tr>
{Lap_Dong}<tr><td class="c">{STT}</td><td>{Ma_Hang}</td><td>{Ten_Hang}</td><td>{Don_Vi}</td><td class="r">{So_Luong}</td><td class="r">{Don_Gia}</td><td class="r">{Giam_Gia_Dong}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Dong}
</table>
<table class="sum"><tr><td>Tổng tiền hàng</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
{Neu_Thu_Khac}<tr><td>Thu khác</td><td class="r">{Thu_Khac}</td></tr>{Het_Neu_Thu_Khac}
{Neu_Thue_GTGT}<tr><td>{Nhan_Thue}</td><td class="r">{Thue_GTGT}</td></tr>{Het_Neu_Thue_GTGT}
{Neu_Lam_Tron}<tr><td>Làm tròn</td><td class="r">{Lam_Tron}</td></tr>{Het_Neu_Lam_Tron}
<tr class="b"><td>Khách cần trả</td><td class="r">{Khach_Can_Tra}</td></tr>
<tr><td>Khách đã trả</td><td class="r">{Khach_Da_Tra}</td></tr>
{Neu_Con_No}<tr class="b"><td>Còn nợ</td><td class="r">{Con_No}</td></tr>{Het_Neu_Con_No}</table>
<div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>
{Neu_Ghi_Chu}<div>Ghi chú: {Ghi_Chu}</div>{Het_Neu_Ghi_Chu}
${signs('Khách hàng', 'Người bán hàng', 'Thủ trưởng đơn vị')}`,
)

// ───────────── Đặt hàng (KV-072) ─────────────
const orderA4 = doc(
  'DH',
  PAGE('A4'),
  `${shopHead}
<h2>PHIẾU ĐẶT HÀNG</h2>
<div class="info"><div>Khách hàng: <b>{Khach_Hang}</b></div><div>Mã khách: {Ma_Khach_Hang}</div>
<div>Người nhận: {Nguoi_Nhan}</div><div>Điện thoại: {Dien_Thoai_Nhan}</div>
<div>Địa chỉ giao: {Dia_Chi_Giao}</div><div>Hẹn giao: {Ngay_Hen_Giao}</div></div>
<table class="lines"><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th><th>Giảm giá</th><th>Thành tiền</th></tr>
{Lap_Dong}<tr><td class="c">{STT}</td><td>{Ma_Hang}</td><td>{Ten_Hang}</td><td>{Don_Vi}</td><td class="r">{So_Luong}</td><td class="r">{Don_Gia}</td><td class="r">{Giam_Gia_Dong}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Dong}
</table>
<table class="sum"><tr><td>Tổng tiền hàng</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
<tr class="b"><td>Khách cần trả</td><td class="r">{Khach_Can_Tra}</td></tr>
{Neu_Tien_Coc}<tr><td>Đã đặt cọc</td><td class="r">{Tien_Coc}</td></tr>{Het_Neu_Tien_Coc}
<tr class="b"><td>Còn phải trả</td><td class="r">{Con_Phai_Tra}</td></tr></table>
<div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>
{Neu_Ghi_Chu}<div>Ghi chú: {Ghi_Chu}</div>{Het_Neu_Ghi_Chu}
${signs('Khách hàng', 'Người lập phiếu', 'Thủ trưởng đơn vị')}`,
)
const orderRoll = doc(
  'DH',
  ROLL(80),
  `${rollHead}<hr><h2>PHIẾU ĐẶT HÀNG</h2>
<div class="c s">Số: {Ma_Chung_Tu} — {Ngay_Thang_Nam}</div>
<div class="s">Khách: {Khach_Hang} · Nhân viên: {Nguoi_Lap}</div>
{Neu_Ngay_Hen_Giao}<div class="s">Hẹn giao: {Ngay_Hen_Giao}</div>{Het_Neu_Ngay_Hen_Giao}
<hr><table>{Lap_Dong}<tr><td colspan="2">{Ten_Hang} ({Don_Vi})</td></tr><tr><td class="s">{So_Luong} × {Don_Gia}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Dong}</table>
<hr><table><tr><td>Tổng tiền hàng</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
<tr class="b to"><td>Khách cần trả</td><td class="r">{Khach_Can_Tra}</td></tr>
{Neu_Tien_Coc}<tr><td>Đã đặt cọc</td><td class="r">{Tien_Coc}</td></tr>{Het_Neu_Tien_Coc}
<tr class="b"><td>Còn phải trả</td><td class="r">{Con_Phai_Tra}</td></tr></table>
{Neu_Ghi_Chu}<div class="s">Ghi chú: {Ghi_Chu}</div>{Het_Neu_Ghi_Chu}`,
)

// ───────────── Trả hàng ─────────────
const returnRoll = doc(
  'TH',
  ROLL(80),
  `${rollHead}<hr><h2>PHIẾU TRẢ HÀNG</h2>
<div class="c s">Số: {Ma_Chung_Tu} — {Ngay_Thang_Nam}</div>
{Neu_Ma_Hoa_Don}<div class="s">Theo hóa đơn: {Ma_Hoa_Don}</div>{Het_Neu_Ma_Hoa_Don}
<div class="s">Khách: {Khach_Hang} · Nhân viên: {Nguoi_Lap}</div>
<hr><table>{Lap_Dong}<tr><td colspan="2">{Ten_Hang} ({Don_Vi})</td></tr><tr><td class="s">{So_Luong} × {Don_Gia}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Dong}</table>
<hr><table><tr><td>Tổng tiền hàng trả</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Phi_Tra_Hang}<tr><td>Phí trả hàng</td><td class="r">{Phi_Tra_Hang}</td></tr>{Het_Neu_Phi_Tra_Hang}
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
<tr class="b to"><td>Cần trả khách</td><td class="r">{Can_Tra_Khach}</td></tr>
<tr><td>Đã trả khách</td><td class="r">{Da_Tra_Khach}</td></tr></table>`,
)
const returnA4 = doc(
  'TH',
  PAGE('A4'),
  `${shopHead}<h2>PHIẾU TRẢ HÀNG</h2>
<div class="info"><div>Khách hàng: <b>{Khach_Hang}</b></div><div>Theo hóa đơn: {Ma_Hoa_Don}</div><div>Nhân viên: {Nguoi_Lap}</div><div>Ghi chú: {Ghi_Chu}</div></div>
<table class="lines"><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th>SL</th><th>Giá trả</th><th>Thành tiền</th></tr>
{Lap_Dong}<tr><td class="c">{STT}</td><td>{Ma_Hang}</td><td>{Ten_Hang}</td><td>{Don_Vi}</td><td class="r">{So_Luong}</td><td class="r">{Don_Gia}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Dong}</table>
<table class="sum"><tr><td>Tổng tiền hàng trả</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Phi_Tra_Hang}<tr><td>Phí trả hàng</td><td class="r">{Phi_Tra_Hang}</td></tr>{Het_Neu_Phi_Tra_Hang}
<tr class="b"><td>Cần trả khách</td><td class="r">{Can_Tra_Khach}</td></tr><tr><td>Đã trả khách</td><td class="r">{Da_Tra_Khach}</td></tr></table>
<div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>${signs('Khách hàng', 'Người lập phiếu', 'Quản lý')}`,
)

// ───────────── Phiếu kho (A4) ─────────────
const stockDoc = (
  title: string,
  info: string,
  cols: [string, string][],
  sum: string,
  sign: [string, string, string],
) =>
  doc(
    title,
    PAGE('A4'),
    `${shopHead}<h2>${title.toUpperCase()}</h2>
<div class="info">${info}<div>Người lập: {Nguoi_Lap}</div>{Neu_Ghi_Chu}<div>Ghi chú: {Ghi_Chu}</div>{Het_Neu_Ghi_Chu}</div>
<table class="lines"><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th>${cols.map(([h]) => `<th>${h}</th>`).join('')}</tr>
{Lap_Dong}<tr><td class="c">{STT}</td><td>{Ma_Hang}</td><td>{Ten_Hang}</td><td>{Don_Vi}</td>${cols
      .map(([, v]) => `<td class="r">{${v}}</td>`)
      .join('')}</tr>{Het_Lap_Dong}</table>
${sum}${signs(...sign)}`,
  )

const purchaseA4 = stockDoc(
  'Phiếu nhập hàng',
  `<div>Nhà cung cấp: <b>{Nha_Cung_Cap}</b></div><div>Kho nhập: {Kho}</div>`,
  [
    ['SL', 'So_Luong'],
    ['Đơn giá', 'Don_Gia'],
    ['Giảm giá', 'Giam_Gia_Dong'],
    ['Thành tiền', 'Thanh_Tien'],
  ],
  `<table class="sum"><tr><td>Tổng tiền hàng</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
{Neu_Chi_Phi_Nhap}<tr><td>Chi phí nhập</td><td class="r">{Chi_Phi_Nhap}</td></tr>{Het_Neu_Chi_Phi_Nhap}
<tr class="b"><td>Cần trả NCC</td><td class="r">{Can_Tra_NCC}</td></tr><tr><td>Đã trả NCC</td><td class="r">{Da_Tra_NCC}</td></tr>
{Neu_Con_No}<tr class="b"><td>Còn nợ</td><td class="r">{Con_No}</td></tr>{Het_Neu_Con_No}</table>
<div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>`,
  ['Người giao hàng', 'Thủ kho', 'Người lập phiếu'],
)
/** CR-066: phiếu đặt hàng gửi NCC — không có kho, có ngày dự kiến nhập, đã trả trước. */
const purchaseOrderA4 = stockDoc(
  'Phiếu đặt hàng nhập',
  `<div>Nhà cung cấp: <b>{Nha_Cung_Cap}</b></div>{Neu_Dien_Thoai_NCC}<div>Điện thoại NCC: {Dien_Thoai_NCC}</div>{Het_Neu_Dien_Thoai_NCC}
{Neu_Ngay_Du_Kien}<div>Ngày dự kiến nhập: {Ngay_Du_Kien}</div>{Het_Neu_Ngay_Du_Kien}<div>Trạng thái: {Trang_Thai}</div>`,
  [
    ['SL', 'So_Luong'],
    ['Đơn giá', 'Don_Gia'],
    ['Giảm giá', 'Giam_Gia_Dong'],
    ['Thành tiền', 'Thanh_Tien'],
  ],
  `<table class="sum"><tr><td>Tổng tiền hàng</td><td class="r">{Tong_Tien_Hang}</td></tr>
{Neu_Giam_Gia}<tr><td>Giảm giá</td><td class="r">{Giam_Gia}</td></tr>{Het_Neu_Giam_Gia}
{Neu_Chi_Phi_Nhap}<tr><td>Chi phí nhập</td><td class="r">{Chi_Phi_Nhap}</td></tr>{Het_Neu_Chi_Phi_Nhap}
<tr class="b"><td>Cần trả NCC</td><td class="r">{Can_Tra_NCC}</td></tr>
{Neu_Da_Tra_NCC}<tr><td>Đã trả trước NCC</td><td class="r">{Da_Tra_NCC}</td></tr>{Het_Neu_Da_Tra_NCC}</table>
<div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>`,
  ['Nhà cung cấp', 'Người duyệt', 'Người lập phiếu'],
)
const supplierReturnA4 = stockDoc(
  'Phiếu trả hàng nhập',
  `<div>Nhà cung cấp: <b>{Nha_Cung_Cap}</b></div><div>Kho xuất: {Kho}</div>`,
  [
    ['SL', 'So_Luong'],
    ['Giá trả', 'Don_Gia'],
    ['Thành tiền', 'Thanh_Tien'],
  ],
  `<table class="sum"><tr><td>Tổng tiền hàng trả</td><td class="r">{Tong_Tien_Hang}</td></tr>
<tr class="b"><td>NCC cần trả</td><td class="r">{Can_Tra_NCC}</td></tr><tr><td>NCC đã trả</td><td class="r">{Da_Tra_NCC}</td></tr></table>
<div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>`,
  ['Nhà cung cấp', 'Thủ kho', 'Người lập phiếu'],
)
const transferA4 = stockDoc(
  'Phiếu chuyển hàng',
  `<div>Từ: <b>{Kho_Chuyen}</b></div><div>Đến: <b>{Kho_Nhan}</b></div><div>Ngày nhận: {Ngay_Nhan}</div><div>Trạng thái: {Trang_Thai}</div>`,
  [
    ['SL chuyển', 'So_Luong'],
    ['Giá chuyển', 'Don_Gia'],
    ['Thành tiền', 'Thanh_Tien'],
  ],
  `<table class="sum"><tr><td>Tổng số lượng</td><td class="r">{Tong_So_Luong}</td></tr><tr class="b"><td>Tổng giá trị</td><td class="r">{Tong_Gia_Tri}</td></tr></table>
{Neu_Bao_Lech}<div><b>Báo lệch:</b> {Bao_Lech}</div>{Het_Neu_Bao_Lech}`,
  ['Người chuyển', 'Người vận chuyển', 'Người nhận'],
)
const stocktakeA4 = stockDoc(
  'Phiếu kiểm kho',
  `<div>Kho: <b>{Kho}</b></div><div>Trạng thái: {Trang_Thai}</div><div>Ngày cân bằng: {Ngay_Can_Bang}</div>`,
  [
    ['Tồn lúc đếm', 'Ton_Kho'],
    ['Thực tế', 'Thuc_Te'],
    ['Lệch', 'SL_Lech'],
    ['Giá trị lệch', 'Gia_Tri_Lech'],
  ],
  `<table class="sum"><tr><td>Tổng thực tế</td><td class="r">{Tong_Thuc_Te}</td></tr>
<tr><td>Lệch tăng</td><td class="r">{Tong_Lech_Tang}</td></tr><tr><td>Lệch giảm</td><td class="r">{Tong_Lech_Giam}</td></tr>
<tr class="b"><td>Tổng chênh lệch</td><td class="r">{Tong_Lech}</td></tr></table>`,
  ['Người kiểm', 'Thủ kho', 'Quản lý'],
)
const issueA4 = (title: string) =>
  stockDoc(
    title,
    `<div>Kho: <b>{Kho}</b></div><div>Lý do / loại: {Ly_Do}</div>`,
    [
      ['SL', 'So_Luong'],
      ['Giá vốn', 'Don_Gia'],
      ['Giá trị', 'Thanh_Tien'],
    ],
    `<table class="sum"><tr><td>Tổng số lượng</td><td class="r">{Tong_So_Luong}</td></tr><tr class="b"><td>Tổng giá trị</td><td class="r">{Tong_Gia_Tri}</td></tr></table>`,
    ['Người đề nghị', 'Thủ kho', 'Quản lý'],
  )

// ───────────── Phiếu thu / chi ─────────────
const cashDoc = (title: string, who: string) =>
  doc(
    title,
    PAGE('A5'),
    `${shopHead}<h2>${title.toUpperCase()}</h2>
<div class="info" style="grid-template-columns:1fr"><div>${who}: <b>{Nguoi_Nop_Nhan}</b></div>
<div>Loại: {Loai_Thu_Chi}</div><div>Quỹ: {Quy} · Phương thức: {Phuong_Thuc}</div>
{Neu_Chung_Tu_Goc}<div>Chứng từ gốc: {Chung_Tu_Goc}</div>{Het_Neu_Chung_Tu_Goc}
<div>Số tiền: <b>{So_Tien}</b></div><div>Bằng chữ: <i>{Tong_Tien_Bang_Chu}</i></div>
{Neu_Ghi_Chu}<div>Lý do: {Ghi_Chu}</div>{Het_Neu_Ghi_Chu}</div>
${signs('Người lập phiếu', who, 'Thủ quỹ')}`,
  )

// ───────────── Phiếu bàn giao ca ─────────────
const shiftRoll = doc(
  'KC',
  ROLL(80),
  `${rollHead}<hr><h2>PHIẾU BÀN GIAO CA</h2>
<div class="c s">Số: {Ma_Chung_Tu}</div>
<div class="s">Nhân viên: {Nhan_Vien}</div><div class="s">Mở ca: {Gio_Mo_Ca}</div><div class="s">Kết ca: {Gio_Ket_Ca}</div>
<hr><table>
<tr><td>Số hóa đơn</td><td class="r">{So_Hoa_Don}</td></tr><tr><td>Doanh thu</td><td class="r">{Doanh_Thu}</td></tr>
{Neu_Ban_No}<tr><td>Bán nợ</td><td class="r">{Ban_No}</td></tr>{Het_Neu_Ban_No}
{Neu_So_Phieu_Tra}<tr><td>Trả hàng ({So_Phieu_Tra} phiếu)</td><td class="r">{Tien_Tra_Hang}</td></tr>{Het_Neu_So_Phieu_Tra}
</table><hr><table>{Lap_Tong_Ca}<tr><td>{Loai} — {Phuong_Thuc}</td><td class="r">{So_Tien}</td></tr>{Het_Lap_Tong_Ca}</table><hr>
<table><tr><td>Tiền đầu ca</td><td class="r">{Tien_Dau_Ca}</td></tr><tr><td>+ Thu tiền mặt</td><td class="r">{Thu_Tien_Mat}</td></tr>
<tr><td>− Chi tiền mặt</td><td class="r">{Chi_Tien_Mat}</td></tr><tr class="b"><td>Tiền mặt dự kiến</td><td class="r">{Tien_Mat_Du_Kien}</td></tr>
<tr class="b"><td>Tiền mặt thực tế</td><td class="r">{Tien_Mat_Thuc_Te}</td></tr><tr class="b to"><td>Chênh lệch</td><td class="r">{Chenh_Lech}</td></tr></table>
{Neu_Ly_Do_Chenh_Lech}<div class="s">Lý do: {Ly_Do_Chenh_Lech}</div>{Het_Neu_Ly_Do_Chenh_Lech}
{Neu_So_Menh_Gia}<hr><table>{Lap_Menh_Gia}<tr><td>{Menh_Gia} × {So_To}</td><td class="r">{Thanh_Tien}</td></tr>{Het_Lap_Menh_Gia}</table>{Het_Neu_So_Menh_Gia}
{Neu_Huy_Sau_Ket_Ca}<hr><div class="s"><b>Có chứng từ bị hủy sau khi đóng ca:</b> {Huy_Sau_Ket_Ca}</div>{Het_Neu_Huy_Sau_Ket_Ca}
<hr><table><tr><td class="c">Người giao ca<br><br><br></td><td class="c">Người nhận ca<br><br><br></td></tr></table>`,
)

// ───────────── Tem mã vạch ─────────────
const label = doc(
  'TEM',
  `<style>
@page { size: 50mm 30mm; margin: 0 }
body { margin: 0; font: 9px/1.2 Arial, sans-serif; color: #000 }
.tem { width: 50mm; height: 30mm; box-sizing: border-box; padding: 1.5mm 2mm; page-break-after: always; overflow: hidden; text-align: center }
.tem .shop { font-size: 8px } .tem .name { font-weight: 700; max-height: 2.4em; overflow: hidden }
.tem svg { width: 100%; height: 11mm } .tem .price { font-size: 12px; font-weight: 700 }
</style>`,
  `{Lap_Dong}<div class="tem"><div class="shop">{Ten_Cua_Hang}</div><div class="name">{Ten_Hang}</div>{Ma_Vach_SVG}<div>{Ma_Vach}</div><div class="price">{Gia_Ban}{Neu_Don_Vi} / {Don_Vi}{Het_Neu_Don_Vi}</div></div>{Het_Lap_Dong}`,
)

export interface BuiltinTemplate {
  docType: PrintDocType
  paperSize: PaperSize
  name: string
  html: string
}

/** Mẫu gốc theo loại + khổ (khổ chưa có mẫu riêng → mẫu khổ mặc định). */
export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  { docType: 'HD', paperSize: 'K80', name: 'Hóa đơn K80', html: invoiceRoll(80) },
  { docType: 'HD', paperSize: 'K57', name: 'Hóa đơn K57', html: invoiceRoll(57) },
  { docType: 'HD', paperSize: 'A4', name: 'Hóa đơn A4', html: invoiceA4 },
  { docType: 'DH', paperSize: 'A4', name: 'Đặt hàng A4', html: orderA4 },
  { docType: 'DH', paperSize: 'K80', name: 'Đặt hàng K80', html: orderRoll },
  { docType: 'TH', paperSize: 'K80', name: 'Trả hàng K80', html: returnRoll },
  { docType: 'TH', paperSize: 'A4', name: 'Trả hàng A4', html: returnA4 },
  { docType: 'PN', paperSize: 'A4', name: 'Phiếu nhập A4', html: purchaseA4 },
  { docType: 'DHN', paperSize: 'A4', name: 'Đặt hàng nhập A4', html: purchaseOrderA4 },
  { docType: 'THN', paperSize: 'A4', name: 'Trả hàng nhập A4', html: supplierReturnA4 },
  { docType: 'CH', paperSize: 'A4', name: 'Phiếu chuyển A4', html: transferA4 },
  { docType: 'KK', paperSize: 'A4', name: 'Phiếu kiểm kho A4', html: stocktakeA4 },
  { docType: 'XH', paperSize: 'A4', name: 'Phiếu xuất hủy A4', html: issueA4('Phiếu xuất hủy') },
  {
    docType: 'XD',
    paperSize: 'A4',
    name: 'Phiếu xuất dùng nội bộ A4',
    html: issueA4('Phiếu xuất dùng nội bộ'),
  },
  { docType: 'PT', paperSize: 'A5', name: 'Phiếu thu A5', html: cashDoc('Phiếu thu', 'Người nộp') },
  { docType: 'PC', paperSize: 'A5', name: 'Phiếu chi A5', html: cashDoc('Phiếu chi', 'Người nhận') },
  { docType: 'KC', paperSize: 'K80', name: 'Bàn giao ca K80', html: shiftRoll },
  { docType: 'TEM', paperSize: 'LABEL', name: 'Tem 50×30mm', html: label },
]

export function builtinTemplate(docType: string, paperSize?: string): BuiltinTemplate {
  const of = BUILTIN_TEMPLATES.filter((t) => t.docType === docType)
  const hit =
    of.find((t) => t.paperSize === paperSize) ??
    of.find((t) => t.paperSize === DEFAULT_PAPER[docType as PrintDocType]) ??
    of[0]
  if (!hit) throw new Error(`Chưa có mẫu in gốc cho loại ${docType}`)
  return hit
}
