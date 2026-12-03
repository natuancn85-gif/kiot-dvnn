import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { khoaCoDinh } from './app'
import {
  chonChiNhanh,
  chuyenHang,
  chuyenKhach,
  doiTacChiNhanhCu,
  ghepChiNhanh,
  NHOM_MAC_DINH,
  nhomKhachCanTao,
  tonDauKy,
} from './chuyen-doi'
import { docBang } from './kiotviet-excel'
import { chuanNgay, chuanSo, chuanTen, congSo, lamTron, type NguonHang, type NguonKhach } from './mo-hinh'

const h = (x: Partial<NguonHang>): NguonHang => ({
  ma: 'A',
  maVach: '',
  ten: 'Hàng A',
  nhom: 'Đồ uống',
  thuongHieu: '',
  loai: 'GOODS',
  dvt: 'Chai',
  giaBan: '5000',
  tonMin: '',
  tonMax: '',
  moTa: '',
  dangKinhDoanh: true,
  maCoBan: '',
  heSo: '',
  ton: [],
  ...x,
})
const k = (x: Partial<NguonKhach>): NguonKhach => ({
  ma: 'K1',
  ten: 'Khách',
  dienThoai: '',
  email: '',
  ngaySinh: '',
  gioiTinh: '',
  toChuc: false,
  congTy: '',
  maSoThue: '',
  diaChi: '',
  khuVuc: '',
  phuongXa: '',
  nhom: '',
  ghiChu: '',
  no: '0',
  diem: '',
  chiNhanh: '1',
  ...x,
})

describe('số', () => {
  it('chuanSo đọc đủ kiểu số của KiotViet', () => {
    expect(chuanSo(25000)).toBe('25000')
    expect(chuanSo('25.000')).toBe('25000')
    expect(chuanSo('1,234.5')).toBe('1234.5')
    expect(chuanSo('0,335')).toBe('0.335')
    expect(chuanSo(3010.333333, 6)).toBe('3010.333333')
    expect(chuanSo(0.1 + 0.2, 4)).toBe('0.3')
    expect(chuanSo(-2500000, 0)).toBe('-2500000')
    expect(chuanSo('abc')).toBe('')
    expect(chuanSo(null)).toBe('')
  })
  it('lamTron ≥ 0,5 làm tròn ra xa 0', () => {
    expect(lamTron('2.5', 0)).toBe('3')
    expect(lamTron('-2.5', 0)).toBe('-3')
    expect(lamTron('9.99995', 4)).toBe('10')
    expect(lamTron('-0.0001', 2)).toBe('0')
  })
  it('congSo cộng chính xác', () => {
    expect(congSo(['0.1', '0.2', '-0.3'])).toBe('0')
    expect(congSo(['150010', '150020', '-20'], 0)).toBe('300010')
  })
  it('chuanTen / chuanNgay', () => {
    expect(chuanTen('Chi nhánh  Đà Nẵng')).toBe(chuanTen('chi nhanh da nang'))
    expect(chuanNgay('1990-05-01T00:00:00')).toBe('1990-05-01')
    expect(chuanNgay('1/5/1990')).toBe('1990-05-01')
  })
})

describe('hàng hóa', () => {
  it('đơn vị cơ bản trước, đơn vị quy đổi sau; combo bỏ qua; nhóm trống → nhóm mặc định', () => {
    const r = chuyenHang([
      h({ ma: 'T1', maCoBan: 'C1', heSo: '24', dvt: 'Thùng', giaBan: '110000' }),
      h({ ma: 'C1', ten: 'Nước', nhom: '' }),
      h({ ma: 'CB', loai: 'COMBO' }),
    ])
    expect(r.dong.map((d) => d[0])).toEqual(['C1', 'T1'])
    expect(r.dong[0]![3]).toBe(NHOM_MAC_DINH)
    expect(r.dong[1]![2]).toBe('Nước') // dòng quy đổi mang tên hàng cơ bản
    expect(r.dong[1]!.slice(13)).toEqual(['C1', '24'])
    expect(r.boQua.map((x) => x.ma)).toEqual(['CB'])
  })
  it('mã vạch trùng (trong file hoặc với hàng khác của app) → bỏ mã vạch, không làm hỏng cả file', () => {
    const r = chuyenHang(
      [h({ ma: 'A', maVach: '111' }), h({ ma: 'B', maVach: '111' }), h({ ma: 'C', maVach: '222' })],
      new Map([['222', 'SP9']]),
    )
    expect(r.dong.map((d) => d[1])).toEqual(['111', '', ''])
    expect(r.canhBao).toHaveLength(2)
  })
  it('hệ số quy đổi ≤ 1 hoặc thiếu hàng cơ bản → nhập như hàng riêng', () => {
    const r = chuyenHang([
      h({ ma: 'C1' }),
      h({ ma: 'T1', maCoBan: 'C1', heSo: '1' }),
      h({ ma: 'T2', maCoBan: 'X', heSo: '6' }),
    ])
    expect(r.dong.every((d) => d[13] === '')).toBe(true)
  })
})

describe('tồn đầu kỳ', () => {
  it('chỉ hàng hóa đơn vị cơ bản, tồn > 0; tồn âm → cảnh báo', () => {
    const r = tonDauKy([
      h({
        ma: 'A',
        ton: [
          { chiNhanh: '1', soLuong: '5', giaVon: '3000.5' },
          { chiNhanh: '2', soLuong: '-2', giaVon: '1' },
        ],
      }),
      h({ ma: 'B', ton: [{ chiNhanh: '1', soLuong: '0', giaVon: '1' }] }),
      h({ ma: 'T', maCoBan: 'A', heSo: '24', ton: [{ chiNhanh: '1', soLuong: '1', giaVon: '1' }] }),
      h({ ma: 'DV', loai: 'SERVICE', ton: [{ chiNhanh: '1', soLuong: '1', giaVon: '1' }] }),
    ])
    expect(r.theoChiNhanh.get('1')).toEqual([{ ma: 'A', soLuong: '5', giaVon: '3000.5' }])
    expect(r.theoChiNhanh.has('2')).toBe(false)
    expect(r.canhBao).toHaveLength(1)
  })
})

describe('khách hàng', () => {
  it('SĐT trùng trong cùng chi nhánh → người sau chuyển SĐT vào ghi chú; khác chi nhánh thì giữ', () => {
    const r = chuyenKhach([
      k({ ma: 'K1', dienThoai: '0909 000 001' }),
      k({ ma: 'K2', dienThoai: '0909000001' }),
      k({ ma: 'K3', dienThoai: '0909000001', chiNhanh: '2' }),
    ])
    const cn1 = r.theoChiNhanh.get('1')!
    expect(cn1[1]![2]).toBe('')
    expect(cn1[1]![15]).toContain('0909000001')
    expect(r.theoChiNhanh.get('2')![0]![2]).toBe('0909000001')
  })
})

describe('chi nhánh', () => {
  const app = [
    { id: 'a', code: 'CN1', name: 'Chi nhánh Trung Tâm' },
    { id: 'b', code: 'CN2', name: 'Chợ' },
  ]
  it('trùng tên (bỏ dấu) → ghép; không trùng → cần tạo; ghép tay thắng', () => {
    const m = ghepChiNhanh(
      [
        { khoa: '1', ten: 'chi nhanh trung tam', dienThoai: '', diaChi: '' },
        { khoa: '2', ten: 'Bến Thành', dienThoai: '', diaChi: '' },
        { khoa: '3', ten: 'Kho sỉ', dienThoai: '', diaChi: '' },
      ],
      app,
      { 'Kho sỉ': 'CN2' },
    )
    expect(m.get('1')?.id).toBe('a')
    expect(m.get('2')).toBeNull()
    expect(m.get('3')?.id).toBe('b')
    expect(m.get('')?.id).toBe('a')
  })
  it('mỗi bên 1 chi nhánh → ghép luôn dù khác tên', () => {
    const m = ghepChiNhanh([{ khoa: '9', ten: 'Cửa hàng', dienThoai: '', diaChi: '' }], [app[0]!])
    expect(m.get('9')?.id).toBe('a')
  })
})

describe('file Excel KiotViet', () => {
  it('nhận loại file theo tiêu đề và đọc cột theo tên KiotViet', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('DanhSach')
    ws.addRow([
      'Loại hàng',
      'Nhóm hàng(3 Cấp)',
      'Mã hàng',
      'Mã vạch',
      'Tên hàng',
      'Giá bán',
      'Giá vốn',
      'Tồn kho',
      'ĐVT',
    ])
    ws.addRow(['Hàng hóa', 'Đồ uống>>Nước', 'SP1', '893', 'Nước', 5000, 3000, 12, 'Chai'])
    const b = await docBang('x.xlsx', Buffer.from(await wb.xlsx.writeBuffer()))
    expect(b?.loai).toBe('hang')
    expect(b?.rows[0]).toMatchObject({
      ma: 'SP1',
      nhom: 'Đồ uống>>Nước',
      giaBan: '5000',
      ton: '12',
      dvt: 'Chai',
    })
  })
})

it('khóa Idempotency cố định theo nội dung, đúng dạng UUID', () => {
  const a = khoaCoDinh('ton-dau', 'kho', '[1]')
  expect(a).toBe(khoaCoDinh('ton-dau', 'kho', '[1]'))
  expect(a).not.toBe(khoaCoDinh('ton-dau', 'kho', '[2]'))
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

it('mã 2FA đúng chuẩn RFC 6238 (SHA-1)', async () => {
  const { maOtp } = await import('./app')
  expect(maOtp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082')
  expect(maOtp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1_111_111_109_000)).toBe('081804')
})

describe('KV-046 — chi nhánh KiotViet đã ngừng', () => {
  const nguonCN = [
    { khoa: '1', ten: 'Chi nhánh A', dienThoai: '', diaChi: '' },
    { khoa: '2', ten: 'Chi nhánh B', dienThoai: '', diaChi: '' },
  ]
  const app = [
    { id: 'a', code: 'CN1', name: 'Chi nhánh A' },
    { id: 'b', code: 'CN2', name: 'Chi nhánh B' },
  ]

  it('không còn dồn lặng lẽ khách chi nhánh cũ vào chi nhánh đầu tiên', () => {
    const g = ghepChiNhanh(nguonCN, app)
    expect(chonChiNhanh(g, '1')?.id).toBe('a')
    expect(chonChiNhanh(g, '')?.id).toBe('a')
    expect(chonChiNhanh(g, '99')).toBeNull()
  })

  it('--chi-nhanh-cu theo tên hoặc mã chi nhánh app', () => {
    expect(chonChiNhanh(ghepChiNhanh(nguonCN, app, {}, 'chi nhanh b'), '99')?.id).toBe('b')
    expect(chonChiNhanh(ghepChiNhanh(nguonCN, app, {}, 'CN2'), '99')?.id).toBe('b')
    expect(chonChiNhanh(ghepChiNhanh(nguonCN, app, {}, 'CN2'), '1')?.id).toBe('a')
    expect(() => ghepChiNhanh(nguonCN, app, {}, 'Không có')).toThrow(/không thấy/)
  })

  it('gom khách / NCC chi nhánh cũ theo mã chi nhánh, cộng nợ', () => {
    const r = doiTacChiNhanhCu({
      chiNhanh: nguonCN,
      khach: [
        k({ ma: 'K1', chiNhanh: '1', no: '100' }),
        k({ ma: 'K2', chiNhanh: '9', no: '100000' }),
        k({ ma: 'K3', chiNhanh: '9', no: '-5000' }),
        k({ ma: 'K4', chiNhanh: '', no: '7' }),
      ],
      ncc: [
        {
          ma: 'N1',
          ten: 'NCC',
          dienThoai: '',
          email: '',
          diaChi: '',
          khuVuc: '',
          phuongXa: '',
          congTy: '',
          maSoThue: '',
          nhom: '',
          ghiChu: '',
          no: '2000',
          chiNhanh: '8',
        },
      ],
    })
    expect(r).toEqual([
      { khoa: '9', khach: 2, ncc: 0, noKhach: '95000', noNcc: '0' },
      { khoa: '8', khach: 0, ncc: 1, noKhach: '0', noNcc: '2000' },
    ])
  })
})

describe('KV-050 — nhóm khách', () => {
  it('lấy cả nhóm chưa có khách, bỏ trùng và nhóm đã có trong app', () => {
    expect(
      nhomKhachCanTao(
        {
          nhomKhach: ['Khách VIP', 'Khách sỉ', 'Nhóm trống'],
          khach: [k({ nhom: 'khách vip, Đại lý' }), k({ nhom: '' })],
        },
        ['KHÁCH SỈ'],
      ),
    ).toEqual(['Khách VIP', 'Nhóm trống', 'Đại lý'])
  })
})

describe('KV-048 — nợ từ ngày', () => {
  it('cộng hóa đơn từ mới về cũ đến khi đủ số nợ → ngày hóa đơn đó', async () => {
    const { tinhNoTuNgay } = await import('./mo-hinh')
    const hd = [
      { ngay: '2024-03-01', tong: '100000' },
      { ngay: '2024-01-01', tong: '100000' },
      { ngay: '2024-02-01', tong: '100000' },
    ]
    expect(tinhNoTuNgay('150000', hd)).toBe('2024-02-01')
    expect(tinhNoTuNgay('100000', hd)).toBe('2024-03-01')
    expect(tinhNoTuNgay('999999', hd)).toBe('2024-01-01') // nợ có từ trước → hóa đơn cũ nhất
    expect(tinhNoTuNgay('0', hd)).toBe('')
    expect(tinhNoTuNgay('-5000', hd)).toBe('')
    expect(tinhNoTuNgay('5000', [])).toBe('')
  })

  it('đọc từ KiotViet giả: khách nợ 150.0xx, hóa đơn 60.000 mỗi 30 ngày → nợ từ hóa đơn thứ 3', async () => {
    const { chayKiotVietGia } = await import('./kiotviet-gia')
    const { docKiotVietApi } = await import('./kiotviet-api')
    const srv = await chayKiotVietGia(0, 5)
    const port = (srv.address() as { port: number }).port
    try {
      const d = await docKiotVietApi({
        gianHang: 'demo',
        clientId: 'x',
        clientSecret: 'y',
        urlXacThuc: `http://localhost:${port}`,
        urlApi: `http://localhost:${port}`,
      })
      const k = d.khach.find((x) => x.ma === 'KHKV0010')!
      const ngay3 = new Date(Date.now() - 65 * 86_400_000).toISOString().slice(0, 10)
      expect(k.noTuNgay).toBe(ngay3)
      expect(d.khach.find((x) => x.ma === 'KHKV0001')!.noTuNgay).toBeUndefined() // không nợ
      expect(d.nguoiDung?.map((u) => u.tenDangNhap)).toEqual(['admin', 'THUNGANKV1', 'kho.kv'])
    } finally {
      srv.close()
    }
  })
})

describe('KV-071 — người dùng', () => {
  it('bỏ tài khoản đã có (không phân biệt hoa thường), chuẩn SĐT, báo tên không hợp lệ', async () => {
    const { nguoiDungCanTao, chuanSdt } = await import('./nguoi-dung')
    expect(chuanSdt('+84 987 663 843')).toBe('0987663843')
    expect(chuanSdt('0909 111 222')).toBe('0909111222')
    expect(chuanSdt('abc')).toBe('')
    const r = nguoiDungCanTao(
      [
        { tenDangNhap: 'ADMIN', ten: 'Chủ', dienThoai: '', email: '' },
        { tenDangNhap: 'HOANGKB', ten: 'Hoàng', dienThoai: '+84 987 663 843', email: 'x' },
        { tenDangNhap: 'hoangkb', ten: 'Trùng', dienThoai: '', email: '' },
        { tenDangNhap: 'tên có dấu', ten: 'Lỗi', dienThoai: '', email: 'a@b.vn' },
      ],
      ['admin'],
    )
    expect(r.tao).toEqual([{ tenDangNhap: 'HOANGKB', ten: 'Hoàng', dienThoai: '0987663843', email: '' }])
    expect(r.boQua).toHaveLength(1)
  })
})
