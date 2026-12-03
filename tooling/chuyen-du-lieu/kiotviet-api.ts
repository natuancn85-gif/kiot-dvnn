/**
 * Đọc dữ liệu từ KiotViet Public API (chỉ ĐỌC, không ghi gì vào KiotViet).
 * Người dùng lấy trong KiotViet: Thiết lập → Thiết lập cửa hàng → Kết nối API → Tạo mới: Client ID + Mã bảo mật.
 * Tài liệu: https://www.kiotviet.vn/huong-dan-su-dung-public-api-retail/
 */
import {
  chuanNgay,
  chuanSo,
  type DuLieuNguon,
  type NguonHang,
  type NguonKhach,
  type NguonNcc,
  type NguonNguoiDung,
  tinhNoTuNgay,
} from './mo-hinh'

export interface KiotVietApiCauHinh {
  /** Tên gian hàng (phần `abc` trong abc.kiotviet.vn). */
  gianHang: string
  clientId: string
  clientSecret: string
  /** Mặc định https://id.kiotviet.vn và https://public.kiotapi.com — đổi được để test. */
  urlXacThuc?: string
  urlApi?: string
  log?: (s: string) => void
  /** KV-048: đọc hóa đơn của khách đang nợ để tính "nợ từ ngày" (mặc định có). */
  noTuNgay?: boolean
}

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON của KiotViet */
type J = any

const PAGE = 100

export async function docKiotVietApi(c: KiotVietApiCauHinh): Promise<DuLieuNguon> {
  const log = c.log ?? (() => {})
  const urlId = c.urlXacThuc ?? 'https://id.kiotviet.vn'
  const urlApi = c.urlApi ?? 'https://public.kiotapi.com'

  const tk = await fetch(`${urlId}/connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      scopes: 'PublicApi.Access',
      grant_type: 'client_credentials',
      client_id: c.clientId,
      client_secret: c.clientSecret,
    }),
  })
  if (!tk.ok)
    throw new Error(
      `KiotViet từ chối Client ID / Mã bảo mật (HTTP ${tk.status}). Kiểm tra lại trong Thiết lập → Kết nối API.`,
    )
  const token = ((await tk.json()) as J).access_token as string

  const get = async (path: string, q: Record<string, string> = {}): Promise<J> => {
    const u = new URL(urlApi + path)
    for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v)
    for (let lan = 1; ; lan++) {
      const r = await fetch(u, { headers: { Retailer: c.gianHang, Authorization: `Bearer ${token}` } })
      if (r.status === 429 && lan <= 5) {
        await new Promise((ok) => setTimeout(ok, 2000 * lan)) // KiotViet giới hạn số lệnh / phút
        continue
      }
      if (!r.ok) {
        const t = await r.text()
        if (r.status === 401 || /retailer/i.test(t))
          throw new Error(
            `KiotViet báo sai tên gian hàng "${c.gianHang}" hoặc chưa cấp quyền (HTTP ${r.status})`,
          )
        throw new Error(`KiotViet ${path}: HTTP ${r.status} ${t.slice(0, 300)}`)
      }
      return r.json()
    }
  }
  const all = async (path: string, q: Record<string, string> = {}): Promise<J[]> => {
    const out: J[] = []
    for (let cur = 0; ; cur += PAGE) {
      const p = await get(path, { ...q, pageSize: String(PAGE), currentItem: String(cur) })
      const data: J[] = p.data ?? []
      out.push(...data)
      if (cur === 0 || cur % 1000 === 0) log(`  ${path}: ${out.length}/${p.total ?? '?'}`)
      if (data.length < PAGE || (p.total !== undefined && out.length >= p.total)) break
    }
    return out
  }

  const canhBao: string[] = []
  log('Đọc chi nhánh…')
  const branches = await all('/branches')
  log('Đọc nhóm hàng…')
  const cats = await all('/categories', { hierachicalData: 'false' })
  const catById = new Map<number, J>(cats.map((x) => [x.categoryId, x]))
  const catPath = (id: number | undefined): string => {
    const parts: string[] = []
    let c0 = id !== undefined ? catById.get(id) : undefined
    for (let i = 0; c0 && i < 5; i++) {
      parts.unshift(String(c0.categoryName).replace(/>>/g, '>').trim())
      c0 = c0.parentId ? catById.get(c0.parentId) : undefined
    }
    return parts.slice(0, 3).join('>>')
  }

  log('Đọc hàng hóa (kèm tồn kho từng chi nhánh)…')
  const prods = await all('/products', {
    includeInventory: 'true',
    includePricebook: 'false',
    includeRemoveIds: 'false',
    orderBy: 'id',
  })
  const codeById = new Map<number, string>(prods.map((p) => [p.id, String(p.code)]))
  const hang: NguonHang[] = prods.map((p): NguonHang => {
    const loai = p.type === 1 ? 'COMBO' : p.type === 3 ? 'SERVICE' : 'GOODS'
    const inv: J[] = p.inventories ?? []
    const minQ = inv.find((x) => x.minQuantity)?.minQuantity
    const maxQ = inv.find((x) => x.maxQuantity)?.maxQuantity
    return {
      ma: String(p.code ?? ''),
      maVach: String(p.barCode ?? '').trim(),
      ten: String(p.fullName ?? p.name ?? '').trim(),
      nhom: catPath(p.categoryId) || String(p.categoryName ?? ''),
      thuongHieu: String(p.tradeMarkName ?? ''),
      loai,
      dvt: String(p.unit ?? ''),
      giaBan: chuanSo(p.basePrice, 0) || '0',
      tonMin: chuanSo(minQ, 3),
      tonMax: chuanSo(maxQ, 3),
      moTa: String(p.description ?? ''),
      dangKinhDoanh: p.isActive !== false && p.allowsSale !== false,
      maCoBan: p.masterUnitId ? (codeById.get(p.masterUnitId) ?? '') : '',
      heSo: p.masterUnitId ? chuanSo(p.conversionValue, 4) : '',
      ton: inv.map((x) => ({
        chiNhanh: String(x.branchId),
        soLuong: chuanSo(x.onHand, 3) || '0',
        giaVon: chuanSo(x.cost, 6) || '0',
      })),
    }
  })
  for (const h of hang)
    if (h.heSo && !h.maCoBan)
      canhBao.push(`Hàng ${h.ma}: không tìm thấy hàng đơn vị cơ bản — nhập như hàng riêng`)

  log('Đọc khách hàng…')
  const custs = await all('/customers', { includeTotal: 'true', includeCustomerGroup: 'true' })
  const khach: NguonKhach[] = custs.map((k) => ({
    ma: String(k.code ?? ''),
    ten: String(k.name ?? '').trim(),
    dienThoai: String(k.contactNumber ?? '').trim(),
    email: String(k.email ?? ''),
    ngaySinh: chuanNgay(k.birthDate),
    gioiTinh: k.gender === true ? 'Nam' : k.gender === false ? 'Nữ' : '',
    toChuc: k.type === 1 || !!k.organization,
    congTy: String(k.organization ?? ''),
    maSoThue: String(k.taxCode ?? ''),
    diaChi: String(k.address ?? ''),
    khuVuc: String(k.locationName ?? ''),
    phuongXa: String(k.wardName ?? ''),
    nhom: String(k.groups ?? '')
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean)
      .join(', '),
    ghiChu: String(k.comments ?? ''),
    no: chuanSo(k.debt, 0) || '0',
    diem: chuanSo(k.totalPoint, 0),
    chiNhanh: k.branchId !== undefined && k.branchId !== null ? String(k.branchId) : '',
  }))

  // KV-050: nhóm khách (cả nhóm chưa có khách nào). Gian hàng cũ không có đường dẫn này → bỏ qua, chỉ cảnh báo.
  let nhomKhach: string[] | undefined
  try {
    const r = await get('/customers/group', {})
    const gs: J[] = Array.isArray(r) ? r : (r.data ?? [])
    nhomKhach = gs.map((g) => String(g.name ?? g.groupName ?? '').trim()).filter(Boolean)
  } catch (e) {
    canhBao.push(
      `Không đọc được danh sách nhóm khách (${e instanceof Error ? e.message : e}) — chỉ tạo nhóm có khách`,
    )
  }

  // KV-048 (CR-033): "nợ từ ngày" của khách đang nợ — đọc hóa đơn mới → cũ đến khi đủ số nợ.
  if (c.noTuNgay !== false) {
    const coNo = khach.filter((k) => /^\d+$/.test(k.no) && k.no !== '0')
    log(`Tính "nợ từ ngày" cho ${coNo.length} khách đang nợ…`)
    let i = 0
    for (const k of coNo) {
      if (++i % 50 === 0) log(`  nợ từ ngày: ${i}/${coNo.length}`)
      try {
        const hd: { ngay: string; tong: string }[] = []
        const can = BigInt(k.no)
        let cong = 0n
        for (let cur = 0; cur < 2000; cur += PAGE) {
          const p = await get('/invoices', {
            customerCode: k.ma,
            orderBy: 'purchaseDate',
            orderDirection: 'Desc',
            pageSize: String(PAGE),
            currentItem: String(cur),
          })
          const data: J[] = p.data ?? []
          for (const h of data) {
            if (h.status === 2) continue // đã hủy
            const tong = chuanSo(h.total, 0) || '0'
            hd.push({ ngay: chuanNgay(h.purchaseDate ?? h.createdDate), tong })
            cong += BigInt(tong.replace(/^-/, '')) * (tong.startsWith('-') ? -1n : 1n)
          }
          if (cong >= can || data.length < PAGE) break
        }
        k.noTuNgay = tinhNoTuNgay(k.no, hd)
      } catch (e) {
        canhBao.push(`Không tính được "nợ từ ngày" của khách ${k.ma}: ${e instanceof Error ? e.message : e}`)
      }
    }
  }

  // KV-071: tài khoản người dùng (Public API không có vai trò / chi nhánh — chủ cửa hàng gán trong app).
  let nguoiDung: NguonNguoiDung[] | undefined
  try {
    const us = await all('/users')
    nguoiDung = us
      .map((u) => ({
        tenDangNhap: String(u.userName ?? '').trim(),
        ten: String(u.givenName ?? u.userName ?? '').trim(),
        dienThoai: String(u.mobilePhone ?? '').trim(),
        email: String(u.email ?? '').trim(),
      }))
      .filter((u) => u.tenDangNhap)
  } catch (e) {
    canhBao.push(`Không đọc được danh sách người dùng (${e instanceof Error ? e.message : e})`)
  }

  log('Đọc nhà cung cấp…')
  const sups = await all('/suppliers', { includeTotal: 'true', includeSupplierGroup: 'true' })
  // Dấu của nợ NCC trong API không thống nhất giữa các phiên bản KiotViet: nếu phần lớn số nợ khác 0 là ÂM thì
  // KiotViet đang ghi "âm = mình nợ NCC" → đổi dấu về quy ước của app (dương = mình nợ NCC). Báo cáo chạy thử in
  // vài NCC nợ nhiều nhất để người dùng so với màn hình KiotViet.
  const noKhac0 = sups.map((s) => Number(s.debt) || 0).filter((x) => x !== 0)
  const daoDau = noKhac0.filter((x) => x < 0).length > noKhac0.length / 2
  if (daoDau) canhBao.push('Nợ NCC: KiotViet ghi số âm cho khoản mình đang nợ — đã đổi dấu')
  const ncc: NguonNcc[] = sups.map((s) => ({
    ma: String(s.code ?? ''),
    ten: String(s.name ?? '').trim(),
    dienThoai: String(s.contactNumber ?? '').trim(),
    email: String(s.email ?? ''),
    diaChi: String(s.address ?? ''),
    khuVuc: String(s.locationName ?? ''),
    phuongXa: String(s.wardName ?? ''),
    congTy: String(s.organization ?? ''),
    maSoThue: String(s.taxCode ?? ''),
    nhom:
      String(s.groups ?? '')
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean)[0] ?? '',
    ghiChu: String(s.comments ?? ''),
    no: chuanSo(daoDau ? -(Number(s.debt) || 0) : Number(s.debt) || 0, 0) || '0',
    chiNhanh: s.branchId !== undefined && s.branchId !== null ? String(s.branchId) : '',
  }))

  return {
    chiNhanh: branches.map((b) => ({
      khoa: String(b.id),
      ten: String(b.branchName ?? ''),
      dienThoai: String(b.contactNumber ?? ''),
      diaChi: String(b.address ?? ''),
    })),
    hang,
    khach,
    ncc,
    nhomKhach,
    nguoiDung,
    canhBao,
  }
}
