/**
 * S22 — Chuyển dữ liệu từ KiotViet sang app. Chạy: `pnpm chuyen-du-lieu [tham số]`.
 *
 * Nguồn (chọn 1):
 *   - KiotViet API: đặt biến môi trường KV_GIAN_HANG, KV_CLIENT_ID, KV_CLIENT_SECRET (KHÔNG ghi vào file trong repo).
 *   - File Excel xuất từ KiotViet: `--excel <thư mục chứa file .xlsx>` (tồn kho theo chi nhánh: xem kiotviet-excel.ts).
 * App: `--app http://localhost:3000` (mặc định), tài khoản Chủ cửa hàng `--tai-khoan admin`, mật khẩu trong APP_MAT_KHAU.
 *
 * Mặc định CHỈ XEM: đọc nguồn, đổi sang mẫu nhập của app, ghi file + báo cáo vào `--ra` (mặc định tooling/chuyen-du-lieu/ket-qua/<giờ>),
 * không ghi gì vào app. Thêm `--ghi` để nhập thật. Chạy lại `--ghi` an toàn: hàng / khách / NCC cập nhật theo mã, phiếu tồn đầu
 * và điều chỉnh nợ dùng khóa sinh từ nội dung (gửi lại → app trả kết quả cũ; nợ đã đúng → bỏ qua).
 *
 * Khách / NCC của chi nhánh KiotViet đã ngừng (không còn trong danh sách chi nhánh — KV-046): báo cáo chạy thử liệt kê theo
 * mã chi nhánh cũ (số lượng + nợ). Nhập thật phải chọn: `--chi-nhanh-cu "<tên hoặc mã chi nhánh app>"` (nhập vào đó) hoặc
 * `--bo-chi-nhanh-cu` (bỏ qua); thiếu cả hai → dừng trước khi ghi.
 *
 * Thứ tự: chi nhánh → hàng hóa → tồn đầu kỳ (phiếu kiểm kho đầu kỳ, giá vốn = giá vốn KiotViet) → nhóm khách → NCC → khách hàng
 * → nợ đầu NCC / khách (phiếu điều chỉnh công nợ) → ĐỐI CHIẾU (đếm lại trong app, so tổng tồn và tổng nợ với nguồn).
 *
 * Tài khoản Chủ cửa hàng phải bật xác thực 2 lớp: đặt APP_2FA_KHOA (khóa base32, công cụ tự tính mã) hoặc APP_OTP (mã 6 số).
 * Chưa bật: thêm `--bat-2fa` để công cụ bật luôn và in khóa cho người dùng thêm vào ứng dụng xác thực trên điện thoại.
 *
 * Ví dụ:
 *   KV_GIAN_HANG=abc KV_CLIENT_ID=... KV_CLIENT_SECRET=... APP_MAT_KHAU=... pnpm chuyen-du-lieu           # chạy thử
 *   KV_GIAN_HANG=abc KV_CLIENT_ID=... KV_CLIENT_SECRET=... APP_MAT_KHAU=... pnpm chuyen-du-lieu --ghi     # nhập thật
 *   APP_MAT_KHAU=... pnpm chuyen-du-lieu --excel ~/Downloads/kiotviet --chi-nhanh-ton "Chi nhánh trung tâm" --ghi
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { App, khoaCoDinh, LoiApp } from './app'
import {
  chuyenHang,
  chuyenKhach,
  chuyenNcc,
  COT_HANG_APP,
  COT_KHACH_APP,
  COT_NCC_APP,
  type ChiNhanhApp,
  chonChiNhanh,
  doiTacChiNhanhCu,
  KHOA_CN_CU,
  nhomKhachCanTao,
  ghepChiNhanh,
  taoXlsx,
  tomTatNguon,
  tonDauKy,
} from './chuyen-doi'
import { docKiotVietApi } from './kiotviet-api'
import { docKiotVietExcel } from './kiotviet-excel'
import { chuanSo, congSo, type DuLieuNguon, laSoKhong } from './mo-hinh'
import { matKhauTam, nguoiDungCanTao } from './nguoi-dung'

const { values: o } = parseArgs({
  options: {
    excel: { type: 'string' },
    'chi-nhanh-ton': { type: 'string' },
    app: { type: 'string', default: process.env.APP_URL ?? 'http://localhost:3000' },
    'tai-khoan': { type: 'string', default: process.env.APP_TAI_KHOAN ?? 'admin' },
    ghi: { type: 'boolean', default: false },
    ghep: { type: 'string', multiple: true, default: [] },
    'khong-tao-chi-nhanh': { type: 'boolean', default: false },
    'chi-nhanh-cu': { type: 'string' },
    'bo-chi-nhanh-cu': { type: 'boolean', default: false },
    'bat-2fa': { type: 'boolean', default: false },
    'vai-tro-nguoi-dung': { type: 'string', default: 'Thu ngân' },
    'chi-nhanh-nguoi-dung': { type: 'string' },
    'sua-ngay-no': { type: 'boolean', default: false },
    /** Chỉ làm một số bước (cách nhau dấu phẩy) — dùng khi dữ liệu đã chuyển rồi, tránh nhập lại hàng / tồn / khách. */
    chi: { type: 'string' },
    ra: { type: 'string' },
  },
})

const BUOC = ['chi-nhanh', 'hang', 'ton', 'nhom-khach', 'doi-tac', 'no', 'ngay-no', 'nguoi-dung'] as const
type Buoc = (typeof BUOC)[number]
const chiLam = o.chi
  ? new Set(
      o.chi
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    )
  : null
for (const b of chiLam ?? [])
  if (!(BUOC as readonly string[]).includes(b))
    throw new Error(`--chi: không có bước "${b}". Các bước: ${BUOC.join(', ')}`)
/** Bước này có làm không (không có `--chi` = làm hết như cũ). */
const lam = (b: Buoc) => !chiLam || chiLam.has(b)
/** `--chi ngay-no` = chỉ lập lại phiếu nợ đầu với ngày gốc (như `--sua-ngay-no`), không đổi số nợ. */
const suaNgayNo = o['sua-ngay-no'] || (chiLam?.has('ngay-no') ?? false)

const t0 = Date.now()
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${s}`)
const ghi = o.ghi!
const outDir =
  o.ra ??
  join(
    new URL('.', import.meta.url).pathname,
    'ket-qua',
    new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19),
  )
mkdirSync(outDir, { recursive: true })

const bc: string[] = [] // báo cáo markdown
const md = (s = '') => bc.push(s)

async function docNguon(): Promise<DuLieuNguon> {
  if (o.excel) {
    log(`Đọc file Excel trong ${o.excel}…`)
    return docKiotVietExcel(o.excel, o['chi-nhanh-ton'])
  }
  const gianHang = process.env.KV_GIAN_HANG
  const clientId = process.env.KV_CLIENT_ID
  const clientSecret = process.env.KV_CLIENT_SECRET
  if (!gianHang || !clientId || !clientSecret)
    throw new Error('Thiếu KV_GIAN_HANG / KV_CLIENT_ID / KV_CLIENT_SECRET (hoặc dùng --excel <thư mục>)')
  log(`Đọc KiotViet API của gian hàng "${gianHang}"…`)
  return docKiotVietApi({
    gianHang,
    clientId,
    clientSecret,
    urlXacThuc: process.env.KV_URL_XAC_THUC,
    urlApi: process.env.KV_URL_API,
    // KV_NO_TU_NGAY=0: không đọc hóa đơn để tính "nợ từ ngày" (nhanh hơn; số ngày nợ tính từ ngày chuyển).
    noTuNgay: process.env.KV_NO_TU_NGAY !== '0',
    log,
  })
}

/** Lỗi nhập file của app có danh sách dòng lỗi → in gọn. */
function moTaLoi(e: unknown): string {
  if (e instanceof LoiApp) {
    const ds = (e.body?.details?.errors ?? []) as { row: number; message: string }[]
    return [
      e.message,
      ...ds.slice(0, 30).map((x) => `  - dòng ${x.row}: ${x.message}`),
      ds.length > 30 ? `  … và ${ds.length - 30} lỗi nữa` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return e instanceof Error ? e.message : String(e)
}

async function main() {
  const nguon = await docNguon()
  const tt = tomTatNguon(nguon)
  log(
    `Nguồn: ${tt.chiNhanh} chi nhánh · ${tt.hangHoa} hàng hóa · ${tt.khachHang} khách · ${tt.nhaCungCap} NCC`,
  )

  const ton = tonDauKy(nguon.hang)
  const cnCu = doiTacChiNhanhCu(nguon)

  // ── App ──
  const app = new App(o.app!.replace(/\/$/, ''), log)
  const matKhau = process.env.APP_MAT_KHAU
  let appCN: ChiNhanhApp[] = []
  const maVachApp = new Map<string, string>()
  if (matKhau) {
    const dn = await app.dangNhap(o['tai-khoan']!, matKhau, {
      khoa2fa: process.env.APP_2FA_KHOA,
      otp: process.env.APP_OTP,
      bat2fa: o['bat-2fa'],
    })
    if (dn.khoa2faMoi) {
      // Ghi ra thư mục kết quả (đã .gitignore, không vào repo) để người dùng thêm vào ứng dụng xác thực trên điện thoại.
      writeFileSync(
        join(outDir, 'xac-thuc-2-lop.txt'),
        `Tài khoản: ${o['tai-khoan']}\nKhóa (nhập tay vào Google Authenticator / Microsoft Authenticator): ${dn.khoa2faMoi}\n${dn.otpauthUrl}\n`,
      )
      log(`Đã bật xác thực 2 lớp. Khóa: ${dn.khoa2faMoi} (đã ghi vào ${join(outDir, 'xac-thuc-2-lop.txt')})`)
      log('Lần chạy sau: đặt APP_2FA_KHOA=<khóa trên>')
    }
    appCN = await app.chiNhanh()
    if (appCN[0])
      for (const p of await app.tatCa('/catalog/products', appCN[0].id, {
        status: 'ALL',
        includeUnits: 'true',
      }))
        if (p.barcode) maVachApp.set(String(p.barcode), String(p.code))
  } else if (ghi) throw new Error('Thiếu APP_MAT_KHAU (mật khẩu tài khoản Chủ cửa hàng của app)')
  else log('Không có APP_MAT_KHAU → chỉ đổi file, không đối chiếu với app')

  // Mã khách / NCC của KiotViet đã có trong app ở chi nhánh KHÁC (thường là dữ liệu mẫu KH000001…, NCC000001…):
  // app không cho một mã ở 2 chi nhánh → đổi mã nhập thành "<mã>-KV" (cố định, chạy lại vẫn ra cùng mã) và ghi chú lại.
  const doiMa: string[] = []
  if (matKhau && appCN[0]) {
    const ghepTam = ghepChiNhanh(
      nguon.chiNhanh,
      appCN,
      Object.fromEntries((o.ghep ?? []).map((x) => x.split('=').map((y) => y.trim()) as [string, string])),
      o['chi-nhanh-cu'],
    )
    for (const [ds, path, ten] of [
      [nguon.khach, '/partners/customers', 'Khách'],
      [nguon.ncc, '/partners/suppliers', 'NCC'],
    ] as const) {
      const coSan = new Map<string, string>()
      for (const b of appCN)
        for (const p of await app.tatCa(path, b.id, { status: 'ALL', branchId: b.id }))
          coSan.set(String(p.code).toLowerCase(), String(p.branchId ?? b.id))
      for (const x of ds) {
        if (!x.ma) continue
        const chu = coSan.get(x.ma.toLowerCase())
        const dich = chonChiNhanh(ghepTam, x.chiNhanh)
        if (chu && (!dich || chu !== dich.id)) {
          const moi = `${x.ma}-KV`
          doiMa.push(`${ten} ${x.ma} (${x.ten}): mã đã dùng ở chi nhánh khác trong app → nhập với mã ${moi}`)
          x.ma = moi
        }
      }
    }
    if (doiMa.length) log(`${doiMa.length} mã khách / NCC trùng với dữ liệu sẵn có trong app → thêm đuôi -KV`)
  }
  // KV-046: gộp khách / NCC chi nhánh cũ vào cùng nhóm với chi nhánh nhận để kiểm SĐT trùng chung một lượt.
  if (o['chi-nhanh-cu'] && appCN.length && cnCu.length) {
    const g0 = ghepChiNhanh(nguon.chiNhanh, appCN, {}, o['chi-nhanh-cu'])
    const dich = g0.get(KHOA_CN_CU)!
    const g1 = ghepChiNhanh(
      nguon.chiNhanh,
      appCN,
      Object.fromEntries((o.ghep ?? []).map((x) => x.split('=').map((y) => y.trim()) as [string, string])),
    )
    const khoaDich = nguon.chiNhanh.find((n) => g1.get(n.khoa)?.id === dich.id)?.khoa ?? KHOA_CN_CU
    const biet = new Set(nguon.chiNhanh.map((n) => n.khoa))
    for (const x of [...nguon.khach, ...nguon.ncc])
      if (x.chiNhanh && !biet.has(x.chiNhanh)) x.chiNhanh = khoaDich
  }
  const khach = chuyenKhach(nguon.khach)
  const ncc = chuyenNcc(nguon.ncc)
  const hang = chuyenHang(nguon.hang, maVachApp)
  const canhBao = [
    ...doiMa,
    ...nguon.canhBao,
    ...hang.canhBao,
    ...ton.canhBao,
    ...khach.canhBao,
    ...ncc.canhBao,
  ]

  md(`# Chuyển dữ liệu KiotViet → app (${ghi ? 'NHẬP THẬT' : 'chạy thử — chưa ghi gì vào app'})`)
  md()
  md(
    `Thời điểm: ${new Date().toLocaleString('vi-VN')}  ·  Nguồn: ${o.excel ? `file Excel (${o.excel})` : `KiotViet API (${process.env.KV_GIAN_HANG})`}`,
  )
  md()
  md('## Số lượng đọc được từ KiotViet')
  md()
  md('| Loại | Số lượng | Sẽ nhập | Bỏ qua |')
  md('| --- | ---: | ---: | ---: |')
  md(`| Hàng hóa (kể cả đơn vị quy đổi) | ${tt.hangHoa} | ${hang.dong.length} | ${hang.boQua.length} |`)
  md(
    `| Khách hàng | ${tt.khachHang} | ${[...khach.theoChiNhanh.values()].flat().length} | ${tt.khachHang - [...khach.theoChiNhanh.values()].flat().length} |`,
  )
  md(
    `| Nhà cung cấp | ${tt.nhaCungCap} | ${[...ncc.theoChiNhanh.values()].flat().length} | ${tt.nhaCungCap - [...ncc.theoChiNhanh.values()].flat().length} |`,
  )
  {
    const n = nhomKhachCanTao(nguon, []).length
    md(`| Nhóm khách (kể cả nhóm chưa có khách) | ${n} | ${n} | 0 |`)
  }
  md()

  // Ghi file trung gian (để người dùng mở xem trước).
  writeFileSync(join(outDir, 'hang-hoa.xlsx'), await taoXlsx(COT_HANG_APP, hang.dong, 'Hàng hóa'))

  const ghepTay = Object.fromEntries(
    (o.ghep ?? []).map((x) => x.split('=').map((s) => s.trim()) as [string, string]),
  )
  const ghep = ghepChiNhanh(nguon.chiNhanh, appCN, ghepTay, appCN.length ? o['chi-nhanh-cu'] : undefined)
  // KV-046: khách / NCC của chi nhánh KiotViet đã ngừng (không còn trong danh sách chi nhánh) — trước đây bị dồn lặng
  // lẽ vào chi nhánh đầu tiên. Giờ: phải chỉ rõ `--chi-nhanh-cu "<chi nhánh app>"`, hoặc `--bo-chi-nhanh-cu` để bỏ qua.
  if (cnCu.length && ghi && (lam('doi-tac') || lam('no')) && !o['chi-nhanh-cu'] && !o['bo-chi-nhanh-cu'])
    throw new Error(
      `Có ${cnCu.reduce((n, g) => n + g.khach + g.ncc, 0)} khách / NCC thuộc chi nhánh KiotViet đã ngừng ` +
        `(${cnCu.map((g) => g.khoa).join(', ')}). Chạy lại với --chi-nhanh-cu "<tên chi nhánh app nhận>" ` +
        'hoặc --bo-chi-nhanh-cu để bỏ qua. Xem báo cáo chạy thử để biết số lượng và nợ.',
    )
  if (ghi && chiLam) {
    // Chỉ làm một phần: không tạo chi nhánh mới — chi nhánh KiotViet chưa ghép được thì dừng, tránh ghi nhầm chi nhánh.
    const thieu = nguon.chiNhanh.filter((n) => !ghep.get(n.khoa) && !o['khong-tao-chi-nhanh'])
    if (thieu.length && !lam('chi-nhanh'))
      throw new Error(
        `Chi nhánh KiotViet chưa có trong app: ${thieu.map((n) => n.ten).join(', ')}. ` +
          'Ghép bằng --ghep "Tên KV=Tên app" hoặc thêm --khong-tao-chi-nhanh.',
      )
  }
  if (ghi && lam('chi-nhanh')) {
    // Tạo chi nhánh còn thiếu.
    const codes = new Set(appCN.map((b) => b.code.toUpperCase()))
    let i = 1
    for (const n of nguon.chiNhanh) {
      if (ghep.get(n.khoa) || o['khong-tao-chi-nhanh']) continue
      while (codes.has(`KV${i}`)) i++
      const b = await app.taoChiNhanh(`KV${i}`, n.ten || `Chi nhánh ${i}`, n.dienThoai, n.diaChi)
      codes.add(b.code.toUpperCase())
      ghep.set(n.khoa, b)
      log(`Tạo chi nhánh ${b.name} (${b.code})`)
    }
  }
  md('## Chi nhánh')
  md()
  md('| KiotViet | App |')
  md('| --- | --- |')
  for (const n of nguon.chiNhanh) {
    const a = ghep.get(n.khoa)
    md(
      `| ${n.ten} | ${a ? `${a.name} (${a.code})` : o['khong-tao-chi-nhanh'] ? '— bỏ qua —' : '**sẽ tạo mới**'} |`,
    )
  }
  md()

  if (cnCu.length) {
    const dich = o['chi-nhanh-cu'] && appCN.length ? chonChiNhanh(ghep, cnCu[0]!.khoa) : null
    md('## Khách / NCC của chi nhánh KiotViet đã ngừng')
    md()
    md(
      dich
        ? `Sẽ nhập vào chi nhánh **${dich.name} (${dich.code})** (theo \`--chi-nhanh-cu\`).`
        : o['chi-nhanh-cu']
          ? `Sẽ nhập vào chi nhánh "${o['chi-nhanh-cu']}" (chưa đăng nhập app nên chưa kiểm tên).`
          : '**Chưa chọn chi nhánh nhận** → không nhập. Thêm `--chi-nhanh-cu "<tên chi nhánh app>"` (hoặc `--bo-chi-nhanh-cu` để bỏ qua).',
    )
    md()
    md('| Mã chi nhánh cũ (KiotViet) | Khách | Nợ khách | NCC | Nợ NCC |')
    md('| --- | ---: | ---: | ---: | ---: |')
    for (const g of cnCu) md(`| ${g.khoa} | ${g.khach} | ${g.noKhach} | ${g.ncc} | ${g.noNcc} |`)
    md()
  }

  const cnApp = (khoa: string) => chonChiNhanh(ghep, khoa)
  const tenCN = (khoa: string) =>
    nguon.chiNhanh.find((x) => x.khoa === khoa)?.ten ?? (khoa ? `chi-nhanh-cu-${khoa}` : '(không rõ)')

  for (const [k, rows] of khach.theoChiNhanh)
    writeFileSync(
      join(outDir, `khach-hang@${tenCN(k).replace(/[\\/:*?"<>|]/g, '_')}.xlsx`),
      await taoXlsx(COT_KHACH_APP, rows, 'Khách hàng'),
    )
  for (const [k, rows] of ncc.theoChiNhanh)
    writeFileSync(
      join(outDir, `nha-cung-cap@${tenCN(k).replace(/[\\/:*?"<>|]/g, '_')}.xlsx`),
      await taoXlsx(COT_NCC_APP, rows, 'NCC'),
    )

  const loi: string[] = []
  const ketQua: string[] = []
  if (ghi) {
    const cn0 = cnApp('')!
    // 1. Hàng hóa
    if (lam('hang'))
      try {
        const r = await app.nhapFile(
          '/catalog/products/import?duplicate=REPLACE_NAME',
          cn0.id,
          await taoXlsx(COT_HANG_APP, hang.dong, 'Hàng hóa'),
          'hang-hoa.xlsx',
        )
        log(`Hàng hóa: thêm ${r.created}, cập nhật ${r.updated}`)
        ketQua.push(`Hàng hóa: thêm mới **${r.created}**, cập nhật **${r.updated}**`)
      } catch (e) {
        loi.push(`Hàng hóa — chưa nhập dòng nào:\n${moTaLoi(e)}`)
      }
    const prods = lam('ton') ? await app.tatCa('/catalog/products', cn0.id, { status: 'ALL' }) : []
    const idTheoMa = new Map(prods.map((p) => [String(p.code).toLowerCase(), p.id as string]))

    // 2. Tồn đầu kỳ — phiếu kiểm kho đầu kỳ, tối đa 1.000 dòng / phiếu.
    for (const [k, lines] of lam('ton') ? [...ton.theoChiNhanh] : []) {
      const b = cnApp(k)
      if (!b) continue
      const wh = await app.khoMacDinh(b.id)
      const ok = lines.filter((l) => idTheoMa.has(l.ma.toLowerCase()))
      if (ok.length < lines.length)
        loi.push(`Tồn đầu ${b.name}: ${lines.length - ok.length} mã chưa có trong app nên chưa nhập tồn`)
      let n = 0
      for (let i = 0; i < ok.length; i += 1000) {
        const part = ok.slice(i, i + 1000)
        const body = {
          action: 'complete',
          warehouseId: wh,
          isOpening: true,
          note: `Tồn đầu kỳ chuyển từ KiotViet (${tenCN(k)}) — phần ${i / 1000 + 1}`,
          lines: part.map((l) => ({
            productId: idTheoMa.get(l.ma.toLowerCase())!,
            actualQty: l.soLuong,
            openingUnitCost: l.giaVon,
          })),
        }
        try {
          await app.call('POST', '/inventory/stocktakes', {
            branch: b.id,
            body,
            key: khoaCoDinh('ton-dau', wh, JSON.stringify(body.lines)),
            what: `Phiếu tồn đầu ${b.name}`,
          })
          n += part.length
        } catch (e) {
          loi.push(moTaLoi(e))
        }
      }
      log(`Tồn đầu ${b.name}: ${n} mã`)
      ketQua.push(`Tồn đầu kỳ ${b.name}: **${n}** mã hàng`)
    }

    // 2b. Nhóm khách (KV-050) — tạo trước cả nhóm chưa có khách; nhóm dùng chung toàn chuỗi.
    if (lam('nhom-khach'))
      try {
        const daCo = await app.tatCa('/partners/customer-groups', cn0.id)
        const moi = nhomKhachCanTao(
          nguon,
          daCo.map((g) => String(g.name)),
        )
        for (const name of moi)
          await app.call('POST', '/partners/customer-groups', {
            branch: cn0.id,
            body: { name, note: 'Chuyển từ KiotViet' },
            what: `Nhóm khách ${name}`,
          })
        log(`Nhóm khách: tạo ${moi.length}`)
        ketQua.push(`Nhóm khách: tạo mới **${moi.length}**`)
      } catch (e) {
        loi.push(`Nhóm khách:\n${moTaLoi(e)}`)
      }

    // 3. NCC rồi khách hàng, theo từng chi nhánh.
    for (const [loai, ds, path, ten] of [
      ['ncc', ncc.theoChiNhanh, '/partners/suppliers/import', 'Nhà cung cấp'],
      ['khach', khach.theoChiNhanh, '/partners/customers/import', 'Khách hàng'],
    ] as const) {
      for (const [k, rows] of ds) {
        const b = cnApp(k)
        if (!b || !rows.length || !lam('doi-tac')) continue
        try {
          const r = await app.nhapFile(
            path,
            b.id,
            await taoXlsx(loai === 'ncc' ? COT_NCC_APP : COT_KHACH_APP, rows),
            `${loai}.xlsx`,
          )
          log(`${ten} ${b.name}: thêm ${r.created}, cập nhật ${r.updated}`)
          ketQua.push(`${ten} ${b.name}: thêm mới **${r.created}**, cập nhật **${r.updated}**`)
        } catch (e) {
          loi.push(`${ten} ${b.name} — chưa nhập dòng nào:\n${moTaLoi(e)}`)
        }
      }
    }

    // 4. CR-044: đẩy bộ đếm mã SP / CB / KH / NCC qua mã lớn nhất vừa nhập → thêm mới không gõ mã khỏi phải dò trùng.
    if (lam('hang') || lam('doi-tac'))
      try {
        const r = await app.call('POST', '/admin/code-counters/sync', {
          branch: cn0.id,
          what: 'Đẩy bộ đếm mã',
        })
        const ds = (r.counters as { prefix: string; next: string }[]).map((x) => x.next).join(', ')
        log(`Bộ đếm mã: mã tự sinh tiếp theo ${ds}`)
        ketQua.push(`Bộ đếm mã tự sinh: tiếp theo **${ds}**`)
      } catch (e) {
        loi.push(`Đẩy bộ đếm mã:\n${moTaLoi(e)}`)
      }
  }
  // Chạy thử với `--chi`: vẫn đếm phần nợ / ngày nợ sẽ sửa (không ghi) để báo trước.
  if (ghi || (chiLam && matKhau)) {
    // 4. Nợ đầu kỳ (bước `no`: đưa nợ app về đúng nợ KiotViet; bước `ngay-no`: chỉ sửa ngày nợ gốc).
    let canSuaNgay = 0
    let lechNo = 0
    let daSuaNgay = 0
    for (const [loai, ds, path] of [
      ['SUPPLIER', nguon.ncc, '/partners/suppliers'],
      ['CUSTOMER', nguon.khach, '/partners/customers'],
    ] as const) {
      if (!lam('no') && !lam('ngay-no')) break
      const coNo = ds.filter((x) => !laSoKhong(x.no))
      const theoCN = new Map<string, typeof coNo>()
      for (const x of coNo) {
        const b = cnApp(x.chiNhanh)
        if (!b) continue
        theoCN.set(b.id, [...(theoCN.get(b.id) ?? []), x])
      }
      let n = 0
      for (const [bid, xs] of theoCN) {
        const list = await app.tatCa(path, bid, { status: 'ALL', branchId: bid })
        const byMa = new Map(list.map((p) => [String(p.code).toLowerCase(), p]))
        for (const x of xs) {
          const p = byMa.get(x.ma.toLowerCase())
          if (!p) {
            loi.push(`Nợ đầu: không thấy ${loai === 'SUPPLIER' ? 'NCC' : 'khách'} ${x.ma} trong app`)
            continue
          }
          // `debt` của app đã là số nợ ròng (âm = khách / NCC đang có tiền dư); `unallocatedCredit` chỉ là phần trong đó.
          const hienTai = chuanSo(String(p.debt ?? '0'), 0) || '0'
          const ngay: string | undefined = 'noTuNgay' in x ? (x.noTuNgay as string | undefined) : undefined
          const body = {
            partnerType: loai,
            partnerId: p.id,
            newDebt: x.no,
            ...(ngay ? { debtSince: ngay } : {}),
            note: 'Nợ đầu kỳ chuyển từ KiotViet',
          }
          // Khóa cũ (chưa có ngày) giữ nguyên để chạy lại không tạo phiếu trùng.
          const khoaMoi = ngay
            ? khoaCoDinh('no-dau', loai, p.id, x.no, ngay)
            : khoaCoDinh('no-dau', loai, p.id, x.no)
          if (hienTai === x.no) {
            // KV-048: nợ đã nhập ở lần chạy trước nhưng chưa có "nợ từ ngày" → số ngày nợ = 0. `--sua-ngay-no`: hủy phiếu cũ
            // (ghi đảo hôm nay) rồi lập lại với ngày nợ gốc — số nợ không đổi.
            const cu = p.oldestOpenDebtAt ? ngayVN(String(p.oldestOpenDebtAt)) : ''
            if (!ngay || !cu || cu <= ngay) continue
            canSuaNgay++
            if (!suaNgayNo || !ghi) continue
            const idCu = khoaCoDinh('no-dau', loai, p.id, x.no)
            try {
              await app.call('POST', `/cashbook/debt-adjustments/${idCu}/cancel`, {
                branch: bid,
                key: khoaCoDinh('huy-no-dau', idCu),
                body: { reason: 'Lập lại với "nợ từ ngày" theo KiotViet' },
                what: `Hủy phiếu nợ đầu ${x.ma}`,
              })
              await app.call('POST', '/cashbook/debt-adjustments', {
                branch: bid,
                key: khoaCoDinh('no-dau-sua-ngay', loai, p.id, x.no, ngay),
                body,
                what: `Nợ đầu ${x.ma} (nợ từ ${ngay})`,
              })
              daSuaNgay++
            } catch (e) {
              loi.push(moTaLoi(e))
            }
            continue
          }
          if (!lam('no')) {
            // Chỉ sửa ngày nợ: nợ app khác KiotViet (đã có giao dịch mới) → không đụng, chỉ đếm để báo.
            lechNo++
            continue
          }
          if (!ghi) {
            n++
            continue
          }
          try {
            await app.call('POST', '/cashbook/debt-adjustments', {
              branch: bid,
              key: khoaMoi,
              body,
              what: `Nợ đầu ${x.ma}`,
            })
            n++
          } catch (e) {
            loi.push(moTaLoi(e))
          }
        }
      }
      if (lam('no')) {
        log(`Nợ đầu ${loai === 'SUPPLIER' ? 'NCC' : 'khách'}: ${ghi ? '' : 'sẽ lập '}${n} phiếu điều chỉnh`)
        ketQua.push(
          `Nợ đầu ${loai === 'SUPPLIER' ? 'nhà cung cấp' : 'khách hàng'}: ${ghi ? '' : 'sẽ lập '}**${n}** phiếu điều chỉnh công nợ`,
        )
      }
    }
    if (lechNo)
      ketQua.push(
        `Nợ: **${lechNo}** khách / NCC có nợ trong app khác KiotViet — không sửa (chỉ chạy bước \`ngay-no\`)`,
      )
    if (canSuaNgay)
      ketQua.push(
        suaNgayNo && ghi
          ? `Nợ từ ngày (KV-048): lập lại **${daSuaNgay}/${canSuaNgay}** phiếu nợ đầu với ngày nợ gốc`
          : suaNgayNo
            ? `Nợ từ ngày (KV-048): sẽ lập lại **${canSuaNgay}** phiếu nợ đầu với ngày nợ gốc (số nợ không đổi)`
            : `Nợ từ ngày (KV-048): **${canSuaNgay}** khách đã nhập nợ nhưng số ngày nợ đang tính từ ngày chuyển — chạy thêm \`--sua-ngay-no\` để lập lại phiếu với ngày nợ gốc`,
      )
  }

  // ── Người dùng (KV-071) ──
  if (nguon.nguoiDung && matKhau && lam('nguoi-dung')) {
    const cn0 = cnApp('') ?? appCN[0]
    const daCo = cn0 ? (await app.tatCa('/platform/users', cn0.id)).map((u) => String(u.username)) : []
    const { tao, boQua } = nguoiDungCanTao(nguon.nguoiDung, daCo)
    canhBao.push(...boQua)
    md('## Người dùng (KV-071)')
    md()
    md(
      `KiotViet ${nguon.nguoiDung.length} tài khoản · app đã có ${nguon.nguoiDung.length - tao.length - boQua.length} · ` +
        `${ghi ? 'tạo' : 'sẽ tạo'} **${tao.length}** (ngừng hoạt động, chưa có mật khẩu dùng được).`,
    )
    md()
    if (ghi && tao.length) {
      const chon = o['chi-nhanh-nguoi-dung']
      const bUser = chon
        ? appCN.find(
            (b) => b.code.toLowerCase() === chon.toLowerCase() || b.name.toLowerCase() === chon.toLowerCase(),
          )
        : cn0
      if (!bUser) throw new Error(`--chi-nhanh-nguoi-dung "${chon}": không thấy chi nhánh này trong app`)
      const roles = (await app.call('GET', '/platform/roles', { branch: bUser.id })).items as {
        id: string
        name: string
      }[]
      const role = roles.find((r) => r.name.toLowerCase() === o['vai-tro-nguoi-dung']!.toLowerCase())
      if (!role)
        throw new Error(`--vai-tro-nguoi-dung "${o['vai-tro-nguoi-dung']}": app không có vai trò này`)
      let n = 0
      for (const u of tao)
        try {
          const r = await app.call('POST', '/platform/users', {
            branch: bUser.id,
            body: {
              username: u.tenDangNhap,
              password: matKhauTam(),
              displayName: u.ten,
              ...(u.dienThoai ? { phone: u.dienThoai } : {}),
              ...(u.email ? { email: u.email } : {}),
              branchRoles: [{ branchId: bUser.id, roleId: role.id }],
            },
            what: `Tạo người dùng ${u.tenDangNhap}`,
          })
          await app.call('POST', `/platform/users/${r.id}/deactivate`, { branch: bUser.id })
          n++
        } catch (e) {
          loi.push(moTaLoi(e))
        }
      log(`Người dùng: tạo ${n} (ngừng hoạt động)`)
      ketQua.push(
        `Người dùng: tạo **${n}** tài khoản ở trạng thái ngừng hoạt động (chi nhánh ${bUser.name}, vai trò ${role.name}). ` +
          'Vào Thiết lập › Người dùng: gán chi nhánh + vai trò, đặt mật khẩu, rồi cho hoạt động.',
      )
    } else if (tao.length) md(tao.map((u) => `- ${u.tenDangNhap}`).join('\n'))
    md()
  }

  // ── Đối chiếu ── (chạy thử: chỉ cho xem app đang có gì, chưa đánh giá khớp)
  const khop = (ok: boolean, sai = '❌') => (!ghi ? '—' : ok ? '✅' : sai)
  md('## Đối chiếu KiotViet ↔ app')
  md()
  if (!matKhau) md('_Chưa đăng nhập app nên chưa đối chiếu._')
  else {
    md('| Mục | KiotViet (sẽ nhập) | App hiện có | Khớp |')
    md('| --- | ---: | ---: | :---: |')
    const cn0 = cnApp('')!
    const prods = await app.tatCa('/catalog/products', cn0.id, { status: 'ALL', includeUnits: 'true' })
    const maApp = new Set(prods.map((p) => String(p.code).toLowerCase()))
    const thieuHang = hang.maDaNhap.filter((m) => m && !maApp.has(m.toLowerCase()))
    md(
      `| Hàng hóa (theo mã) | ${hang.maDaNhap.length} | ${hang.maDaNhap.length - thieuHang.length} | ${khop(!thieuHang.length)} |`,
    )
    for (const [k, lines] of ton.theoChiNhanh) {
      const b = cnApp(k)
      if (!b) continue
      const wh = await app.khoMacDinh(b.id)
      const st = await app.tatCa('/catalog/products', b.id, { status: 'ALL', warehouseId: wh })
      const tonApp = new Map(
        st.map((p) => [String(p.code).toLowerCase(), String(p.onHand ?? p.stock?.onHand ?? '0')]),
      )
      const lech = lines.filter(
        (l) => chuanSo(tonApp.get(l.ma.toLowerCase()) ?? '0', 3) !== chuanSo(l.soLuong, 3),
      )
      md(
        `| Tồn kho ${b.name} (tổng SL) | ${congSo(
          lines.map((l) => l.soLuong),
          3,
        )} | ${congSo(
          lines.map((l) => tonApp.get(l.ma.toLowerCase()) ?? '0'),
          3,
        )} | ${khop(!lech.length, `❌ lệch ${lech.length} mã`)} |`,
      )
      if (ghi && lech.length)
        canhBao.push(
          ...lech
            .slice(0, 20)
            .map(
              (l) =>
                `Tồn ${b.name} mã ${l.ma}: KiotViet ${l.soLuong}, app ${tonApp.get(l.ma.toLowerCase()) ?? '0'}`,
            ),
        )
    }
    for (const [ten, ds, path] of [
      ['Khách hàng', nguon.khach.filter((x) => x.ten), '/partners/customers'],
      ['Nhà cung cấp', nguon.ncc.filter((x) => x.ten), '/partners/suppliers'],
    ] as const) {
      const theoCN = new Map<string, typeof ds>()
      for (const x of ds) {
        const b = cnApp(x.chiNhanh)
        if (b) theoCN.set(b.id, [...(theoCN.get(b.id) ?? []), x] as typeof ds)
      }
      for (const [bid, xs] of theoCN) {
        const b = [...ghep.values()].find((y) => y?.id === bid)!
        const list = await app.tatCa(path, bid, { status: 'ALL', branchId: bid })
        const byMa = new Map(list.map((p) => [String(p.code).toLowerCase(), p]))
        const co = xs.filter((x) => byMa.has(x.ma.toLowerCase()))
        md(`| ${ten} ${b.name} | ${xs.length} | ${co.length} | ${khop(co.length === xs.length)} |`)
        const noApp = co.map((x) => {
          const p = byMa.get(x.ma.toLowerCase())
          return chuanSo(String(p.debt ?? '0'), 0) || '0'
        })
        const noNguon = congSo(
          xs.map((x) => x.no),
          0,
        )
        const tongApp = congSo(noApp, 0)
        // Từng đối tác lệch nợ → ghi chú (tối đa 30 / chi nhánh) để dò nguyên nhân.
        let nLech = 0
        co.forEach((x, i) => {
          if (ghi && noApp[i] !== x.no && nLech++ < 30)
            canhBao.push(`Nợ ${ten.toLowerCase()} ${b.name} mã ${x.ma}: KiotViet ${x.no}, app ${noApp[i]}`)
        })
        const thieu = xs.filter((x) => !byMa.has(x.ma.toLowerCase()))
        if (ghi && thieu.length)
          canhBao.push(
            `${ten} ${b.name} chưa có trong app: ${thieu
              .slice(0, 30)
              .map((x) => x.ma)
              .join(', ')}${thieu.length > 30 ? '…' : ''}`,
          )
        md(
          `| Tổng nợ ${ten.toLowerCase()} ${b.name} | ${noNguon} | ${tongApp} | ${khop(noNguon === tongApp)} |`,
        )
      }
    }
  }
  md()
  if (ketQua.length) {
    md(ghi ? '## Đã nhập' : '## Sẽ nhập (chạy thử)')
    md()
    for (const x of ketQua) md(`- ${x}`)
    md()
  }
  if (loi.length) {
    md('## ❌ Lỗi cần xử lý')
    md()
    for (const x of loi) md('```\n' + x + '\n```')
    md()
  }
  if (hang.boQua.length) {
    md('## Hàng bỏ qua')
    md()
    md('| Mã | Tên | Lý do |')
    md('| --- | --- | --- |')
    for (const x of hang.boQua) md(`| ${x.ma} | ${x.ten} | ${x.lyDo} |`)
    md()
  }
  const noNcc = [...nguon.ncc]
    .filter((x) => !laSoKhong(x.no))
    .sort((a, b) => b.no.length - a.no.length || (b.no > a.no ? 1 : -1))
  if (noNcc.length) {
    md('## Kiểm tra dấu nợ nhà cung cấp (so với màn hình KiotViet)')
    md()
    md('Số dương = mình đang nợ NCC. Nếu ngược với KiotViet, báo lại để đổi dấu.')
    md()
    for (const x of noNcc.slice(0, 5)) md(`- ${x.ma} ${x.ten}: ${x.no}`)
    md()
  }
  const diem = nguon.khach.filter((k) => k.diem && !laSoKhong(k.diem)).length
  if (diem)
    canhBao.push(`${diem} khách có điểm tích lũy ở KiotViet — app chưa có số dư điểm nên chưa chuyển điểm`)
  if (canhBao.length) {
    md(`## Ghi chú (${canhBao.length})`)
    md()
    for (const x of canhBao.slice(0, 300)) md(`- ${x}`)
    if (canhBao.length > 300) md(`- … và ${canhBao.length - 300} ghi chú nữa`)
  }
  writeFileSync(join(outDir, 'bao-cao.md'), bc.join('\n') + '\n')
  log(`Xong. Báo cáo: ${join(outDir, 'bao-cao.md')}`)
  if (loi.length) {
    log(`Có ${loi.length} lỗi — xem báo cáo`)
    process.exitCode = 1
  }
}

main().catch((e) => {
  console.error('❌ ' + moTaLoi(e))
  process.exit(1)
})

/** Ngày (YYYY-MM-DD) theo giờ Việt Nam của một mốc ISO. */
function ngayVN(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
}
