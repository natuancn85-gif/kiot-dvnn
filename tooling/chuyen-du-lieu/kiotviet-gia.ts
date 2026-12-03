/**
 * KiotViet API GIẢ để thử công cụ chuyển dữ liệu mà không cần gian hàng thật (dữ liệu theo đúng dạng JSON của Public API).
 * Chạy: `tsx tooling/chuyen-du-lieu/kiotviet-gia.ts [cổng=3999] [số mã hàng=250]`, rồi:
 *   KV_URL_XAC_THUC=http://localhost:3999 KV_URL_API=http://localhost:3999 KV_GIAN_HANG=demo KV_CLIENT_ID=x KV_CLIENT_SECRET=y \
 *   APP_MAT_KHAU=123456 pnpm chuyen-du-lieu --ghi
 * Cũng dùng trong test (`taoDuLieuGia`).
 */
import { createServer, type Server } from 'node:http'

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON giả */
export function taoDuLieuGia(soHang = 250) {
  const branches = [
    { id: 101, branchName: 'Chi nhánh 1 - Trung tâm', address: '12 Lê Lợi', contactNumber: '0281234567' },
    { id: 102, branchName: 'Cửa hàng Bến Thành', address: '1 Phan Bội Châu', contactNumber: '0287654321' },
  ]
  const categories = [
    { categoryId: 1, categoryName: 'Đồ uống', parentId: null },
    { categoryId: 2, categoryName: 'Nước ngọt', parentId: 1 },
    { categoryId: 3, categoryName: 'Bánh kẹo', parentId: null },
  ]
  const products: any[] = []
  for (let i = 1; i <= soHang; i++) {
    const id = 1000 + i
    products.push({
      id,
      code: `KV${String(i).padStart(5, '0')}`,
      barCode: `893${String(i).padStart(10, '0')}`,
      name: `Hàng thử ${i}`,
      fullName: `Hàng thử ${i}`,
      categoryId: i % 3 === 0 ? 3 : 2,
      categoryName: i % 3 === 0 ? 'Bánh kẹo' : 'Nước ngọt',
      tradeMarkName: i % 2 ? 'Thương hiệu A' : '',
      type: 2,
      unit: 'Chai',
      basePrice: 5000 + i * 100,
      isActive: i % 50 !== 0,
      allowsSale: true,
      inventories: [
        {
          branchId: 101,
          branchName: 'Chi nhánh 1 - Trung tâm',
          cost: 3000 + i * 10 + 0.333333,
          onHand: i % 7 === 0 ? 0 : i,
          minQuantity: 0,
          maxQuantity: 0,
        },
        {
          branchId: 102,
          branchName: 'Cửa hàng Bến Thành',
          cost: 3000 + i * 10,
          onHand: i % 5 === 0 ? -2 : 3,
        },
      ],
    })
  }
  // Thùng 24 chai của hàng 1, một combo, một dịch vụ, một hàng trùng mã vạch.
  products.push({
    id: 9001,
    code: 'KVT00001',
    barCode: '8930000099991',
    name: 'Hàng thử 1',
    fullName: 'Hàng thử 1 (Thùng)',
    categoryId: 2,
    type: 2,
    unit: 'Thùng',
    basePrice: 120000,
    masterUnitId: 1001,
    conversionValue: 24,
    isActive: true,
    inventories: [{ branchId: 101, cost: 72000, onHand: 0.04 }],
  })
  products.push({
    id: 9002,
    code: 'COMBO1',
    name: 'Combo quà Tết',
    fullName: 'Combo quà Tết',
    categoryId: 3,
    type: 1,
    unit: 'Hộp',
    basePrice: 250000,
    inventories: [],
  })
  products.push({
    id: 9003,
    code: 'DV001',
    name: 'Phí giao hàng',
    fullName: 'Phí giao hàng',
    categoryId: 3,
    type: 3,
    unit: 'Lần',
    basePrice: 15000,
    inventories: [],
  })
  products.push({
    id: 9004,
    code: 'KVX00001',
    barCode: '8930000000001',
    name: 'Hàng trùng mã vạch',
    fullName: 'Hàng trùng mã vạch',
    categoryId: 3,
    type: 2,
    unit: 'Gói',
    basePrice: 7000,
    inventories: [{ branchId: 101, cost: 5000, onHand: 10 }],
  })

  const customers: any[] = []
  for (let i = 1; i <= 120; i++)
    customers.push({
      id: 5000 + i,
      code: `KHKV${String(i).padStart(4, '0')}`,
      name: `Khách thử ${i}`,
      contactNumber: i === 7 ? '0909000001' : `0909${String(i).padStart(6, '0')}`, // khách 7 trùng SĐT khách 1
      gender: i % 2 === 0,
      birthDate: i % 4 === 0 ? '1990-05-0' + ((i % 9) + 1) + 'T00:00:00' : undefined,
      address: `${i} Nguyễn Trãi`,
      locationName: 'Hồ Chí Minh - Quận 1',
      wardName: 'Phường Bến Nghé',
      debt: i % 10 === 0 ? 150000 + i : i % 13 === 0 ? -(50000 + i) : 0,
      totalPoint: i % 3 === 0 ? 12 : 0,
      branchId: i % 2 ? 101 : 102,
      groups: i % 5 === 0 ? 'Khách sỉ' : '',
    })
  // Mã trùng với dữ liệu mẫu của app (KH000007, NCC000003 nằm ở CN2 của dữ liệu mẫu).
  customers.push({
    id: 5999,
    code: 'KH000007',
    name: 'Khách trùng mã mẫu',
    contactNumber: '0911222333',
    debt: 99000,
    branchId: 101,
  })
  // KV-046: khách của chi nhánh đã ngừng (109 không có trong /branches).
  customers.push({
    id: 5998,
    code: 'KHKVCU01',
    name: 'Khách chi nhánh cũ',
    contactNumber: '0911000999',
    debt: 45000,
    branchId: 109,
  })
  const suppliers = [
    {
      id: 7009,
      code: 'NCC000003',
      name: 'NCC trùng mã mẫu',
      contactNumber: '0286666666',
      debt: -100000,
      branchId: 101,
    },
    {
      id: 7001,
      code: 'NCCKV01',
      name: 'Công ty Nước giải khát Sài Gòn',
      contactNumber: '0283333333',
      debt: -2500000,
      branchId: 101,
    },
    {
      id: 7002,
      code: 'NCCKV02',
      name: 'Đại lý bánh kẹo Hải Hà',
      contactNumber: '0284444444',
      debt: 0,
      branchId: 101,
    },
    {
      id: 7003,
      code: 'NCCKV03',
      name: 'Nhà phân phối Minh Long',
      contactNumber: '0285555555',
      debt: -800000,
      branchId: 102,
    },
  ]
  // KV-050: nhóm khách, có nhóm chưa có khách nào.
  const customerGroups = [
    { id: 1, name: 'Khách sỉ' },
    { id: 2, name: 'Khách VIP (chưa có khách)' },
  ]
  // KV-048: hóa đơn của khách đang nợ (mỗi 30 ngày 1 hóa đơn 60.000, mới nhất cách đây 5 ngày) → "nợ từ ngày".
  const invoices: any[] = []
  const ngay = (truoc: number) => new Date(Date.now() - truoc * 86_400_000).toISOString().slice(0, 19)
  for (const c of customers)
    if (c.debt > 0)
      for (let j = 0; j < 4; j++)
        invoices.push({
          code: `HD${c.id}${j}`,
          customerCode: c.code,
          purchaseDate: ngay(5 + 30 * j),
          total: 60000,
          status: 1,
        })
  // KV-071: người dùng.
  const users = [
    { id: 1, userName: 'admin', givenName: 'Chủ gian hàng' },
    { id: 2, userName: 'THUNGANKV1', givenName: 'Thu ngân thử 1', mobilePhone: '+84 909 111 222' },
    { id: 3, userName: 'kho.kv', givenName: 'Kho thử', mobilePhone: '' },
  ]
  return { branches, categories, products, customers, suppliers, customerGroups, invoices, users }
}

export function chayKiotVietGia(port: number, soHang = 250): Promise<Server> {
  const d = taoDuLieuGia(soHang)
  const sets: Record<string, any[]> = {
    '/branches': d.branches,
    '/categories': d.categories,
    '/products': d.products,
    '/customers': d.customers,
    '/suppliers': d.suppliers,
    '/customers/group': d.customerGroups,
    '/users': d.users,
  }
  const srv = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x')
    const json = (code: number, b: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' })
      res.end(JSON.stringify(b))
    }
    if (u.pathname === '/connect/token' && req.method === 'POST')
      return json(200, { access_token: 'tok-gia', expires_in: 86400 })
    if (req.headers.authorization !== 'Bearer tok-gia') return json(401, { message: 'Unauthorized' })
    if (!req.headers.retailer) return json(400, { message: 'Retailer is required' })
    const cc = u.searchParams.get('customerCode')
    const all =
      u.pathname === '/invoices'
        ? d.invoices
            .filter((x) => !cc || x.customerCode === cc)
            .sort((a, b) => (a.purchaseDate < b.purchaseDate ? 1 : -1))
        : sets[u.pathname]
    if (!all) return json(404, { message: 'not found' })
    const size = Math.min(Number(u.searchParams.get('pageSize') ?? 20), 100)
    const cur = Number(u.searchParams.get('currentItem') ?? 0)
    return json(200, { total: all.length, pageSize: size, data: all.slice(cur, cur + size) })
  })
  return new Promise((ok) => srv.listen(port, () => ok(srv)))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] ?? 3999)
  await chayKiotVietGia(port, Number(process.argv[3] ?? 250))
  console.log(`KiotViet giả chạy tại http://localhost:${port}`)
}
