/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import {
  type DocumentHandler,
  type PostingEngine,
  StockQuery,
  buildStockLines,
  emptyPlan,
} from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { CatalogQuery, PriceBookUpdater, PriceQuery } from '../src/modules/catalog'
import { POSTING_ENGINE } from '../src/modules/platform'
import { bootApp, type TestApp } from './helpers'

let T: TestApp
let admin: string
let catId: string
let engine: PostingEngine
const H = () => ({ token: admin, branch: T.ids.b1 })
const flush = () => T.app.get(PriceBookUpdater).flush()

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm thử' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

/** Handler thử: nhập / xuất theo hàng hóa + hệ số (như module chứng từ sẽ làm — luôn quy về đơn vị cơ bản). */
interface MoveDoc {
  code: string
  branchId: string
  warehouseId: string
  lines: { productId: string; qty: string; value?: string }[]
  out?: boolean
}
const moveHandler = (
  products: Awaited<ReturnType<typeof CatalogQuery.getProductsForDocument>>,
): DocumentHandler<MoveDoc> => ({
  docType: 'TEST_MOVE',
  validateStatic() {},
  lockKeys: (d) => ({
    stock: d.lines.map((l) => ({
      branchId: d.branchId,
      warehouseId: d.warehouseId,
      productId: products.get(l.productId)!.baseProductId,
    })),
  }),
  buildLedgerPlan(d, snap) {
    const p = emptyPlan()
    p.stock = buildStockLines(
      snap,
      d.lines.map((l) => {
        const info = products.get(l.productId)!
        return {
          warehouseId: d.warehouseId,
          productId: info.baseProductId,
          qty: info.conversionValue.times(l.qty).toString(),
          kind: d.out ? 'OUT' : 'IN_PRICED',
          value: d.out ? undefined : l.value,
          docLineId: null,
        }
      }),
    )
    return p
  },
  checkConstraints: () => [],
  async saveDocument() {},
  presetCode: (d) => d.code,
})
const wh = async () =>
  (await T.t.pool.query(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1])).rows[0]
    .id as string
const post = async (doc: MoveDoc) => {
  const m = await CatalogQuery.getProductsForDocument(
    T.t.pool,
    doc.lines.map((l) => l.productId),
    doc.branchId,
  )
  return engine.post(moveHandler(m), doc, {
    clientUuid: crypto.randomUUID(),
    actorId: T.ids.admin,
    branchId: doc.branchId,
    source: 'web',
  })
}

describe('Hàng hóa & đơn vị quy đổi (02 B1)', () => {
  it('nước suối chai / lốc ×6 / thùng ×24 → bán 1 thùng trừ 24 chai, thẻ kho −24 (nghiệm thu 1)', async () => {
    const r = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: 'Nước suối 500ml',
        categoryId: catId,
        unitName: 'Chai',
        basePrice: '5000',
        barcode: '8930000000017',
        units: [
          { unitName: 'Lốc', conversionValue: '6', basePrice: '28000' },
          { unitName: 'Thùng', conversionValue: '24', basePrice: '110000', barcode: '8930000000024' },
        ],
      },
    })
    expect(r.status).toBe(201)
    expect(r.body.code).toMatch(/^SP\d{6}$/)
    expect(r.body.units.map((u: any) => [u.unitName, u.conversionValue])).toEqual([
      ['Lốc', '6.0000'],
      ['Thùng', '24.0000'],
    ])
    const thung = r.body.units[1].id
    const w = await wh()
    await post({
      code: 'TIN1',
      branchId: T.ids.b1,
      warehouseId: w,
      lines: [{ productId: r.body.id, qty: '100', value: '400000' }],
    })
    await post({
      code: 'TOUT1',
      branchId: T.ids.b1,
      warehouseId: w,
      out: true,
      lines: [{ productId: thung, qty: '1' }],
    })
    const oh = await StockQuery.onHand(T.t.pool, { warehouseId: w, productIds: [r.body.id] })
    expect(oh[0]!.onHand.toString()).toBe('76')
    const card = await T.api('GET', `/api/v1/catalog/products/${thung}/stock-card`, H())
    expect(card.body.items.map((x: any) => x.qtyChange)).toContain('-24')
    // Danh sách: tồn theo đơn vị; thùng = 76 / 24.
    const det = await T.api('GET', `/api/v1/catalog/products/${thung}`, H())
    expect(det.body.onHand).toBe('3.1667')
    expect(det.body.cost).toBe('96000') // 4.000 × 24 (chủ cửa hàng có quyền xem giá vốn)
    // Quét mã vạch thùng → đúng hàng thùng.
    const lk = await T.api('GET', '/api/v1/catalog/lookup?barcode=8930000000024', H())
    expect(lk.body.item.id).toBe(thung)
    await assertInvariants(T.t.pool)
  })

  it('không có quyền xem giá vốn → không trả giá vốn', async () => {
    const tok = await T.token('thungan')
    const list = await T.api('GET', '/api/v1/catalog/products?q=8930000000017', {
      token: tok,
      branch: T.ids.b1,
    })
    expect(list.status).toBe(200)
    expect(list.body.items[0].cost).toBeUndefined()
    expect(list.body.items[0].onHand).toBe('76')
  })

  it('serial + hệ số lẻ → lỗi; hệ số nguyên → lưu được (nghiệm thu 5)', async () => {
    // CR-035: Serial/IMEI bật theo chi nhánh — cần ít nhất 1 chi nhánh bật.
    await T.t.pool.query(
      `INSERT INTO settings(id, scope, branch_id, key, value) VALUES (gen_random_uuid(),'BRANCH',$1,'serial_tracking_enabled','true')
      ON CONFLICT (scope, branch_id, key) DO UPDATE SET value = 'true'`,
      [T.ids.b1],
    )
    const body = (conv: string) => ({
      name: 'Điện thoại X',
      categoryId: catId,
      unitName: 'Cái',
      basePrice: '1000000',
      isSerialTracked: true,
      units: [{ unitName: 'Hộp', conversionValue: conv, basePrice: '9000000' }],
    })
    const bad = await T.api('POST', '/api/v1/catalog/products', { ...H(), body: body('2.5') })
    expect(bad.status).toBe(400)
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    expect(bad.body.message).toMatch(/số nguyên/)
    expect((await T.api('POST', '/api/v1/catalog/products', { ...H(), body: body('10') })).status).toBe(201)
    await T.t.pool.query(`UPDATE settings SET value = 'false' WHERE key = 'serial_tracking_enabled'`)
  })

  it('mã vạch không trùng giữa các hàng; dịch vụ không có đơn vị quy đổi; combo để GĐ2', async () => {
    const dup = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Trùng', categoryId: catId, basePrice: '1', barcodes: ['8930000000024'] },
    })
    expect(dup.body.code).toBe('DUPLICATE_VALUE')
    const sv = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: 'Phí giao hàng',
        type: 'SERVICE',
        categoryId: catId,
        basePrice: '20000',
        units: [{ unitName: 'x', conversionValue: '2', basePrice: '1' }],
      },
    })
    expect(sv.body.code).toBe('VALIDATION_FAILED')
    const cb = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Combo', type: 'COMBO', categoryId: catId, basePrice: '1' },
    })
    expect(cb.body.code).toBe('VALIDATION_FAILED')
  })

  it('ngừng kinh doanh ở CN1 → CN1 không bán được, CN2 vẫn bán (nghiệm thu 3); áp cho cả đơn vị quy đổi', async () => {
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: {
          name: 'Bánh quy',
          categoryId: catId,
          unitName: 'Gói',
          basePrice: '10000',
          units: [{ unitName: 'Thùng', conversionValue: '20', basePrice: '190000' }],
        },
      })
    ).body
    await T.api('POST', `/api/v1/catalog/products/${p.id}/deactivate`, {
      ...H(),
      body: { branchIds: [T.ids.b1] },
    })
    const m1 = await CatalogQuery.getProductsForDocument(T.t.pool, [p.id, p.units[0].id], T.ids.b1)
    const m2 = await CatalogQuery.getProductsForDocument(T.t.pool, [p.id, p.units[0].id], T.ids.b2)
    expect([...m1.values()].map((x) => x.activeInBranch)).toEqual([false, false])
    expect([...m2.values()].map((x) => x.activeInBranch)).toEqual([true, true])
    await T.api('POST', `/api/v1/catalog/products/${p.id}/deactivate`, { ...H(), body: {} })
    expect(
      (await CatalogQuery.getProductsForDocument(T.t.pool, [p.id], T.ids.b2)).get(p.id)!.activeInBranch,
    ).toBe(false)
    await T.api('POST', `/api/v1/catalog/products/${p.id}/activate`, { ...H(), body: {} })
    expect(
      (await CatalogQuery.getProductsForDocument(T.t.pool, [p.units[0].id], T.ids.b1)).get(p.units[0].id)!
        .activeInBranch,
    ).toBe(true)
  })

  it('xóa hàng còn tồn → chặn; tồn 0 → ẩn, chứng từ cũ hiện "{DEL}" (nghiệm thu 4)', async () => {
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: 'Kẹo dẻo', categoryId: catId, unitName: 'Gói', basePrice: '3000' },
      })
    ).body
    const w = await wh()
    await post({
      code: 'TIN-K',
      branchId: T.ids.b1,
      warehouseId: w,
      lines: [{ productId: p.id, qty: '2', value: '4000' }],
    })
    const blocked = await T.api('DELETE', `/api/v1/catalog/products/${p.id}`, H())
    expect(blocked.body.code).toBe('VALIDATION_FAILED')
    await post({
      code: 'TOUT-K',
      branchId: T.ids.b1,
      warehouseId: w,
      out: true,
      lines: [{ productId: p.id, qty: '2' }],
    })
    expect((await T.api('DELETE', `/api/v1/catalog/products/${p.id}`, H())).status).toBe(204)
    const after = await T.api('GET', `/api/v1/catalog/products/${p.id}`, H())
    expect(after.body.name).toBe('Kẹo dẻo {DEL}')
    expect(after.body.deleted).toBe(true)
    // Mã cũ dùng lại được.
    expect(
      (
        await T.api('POST', '/api/v1/catalog/products', {
          ...H(),
          body: { code: p.code, name: 'Kẹo mới', categoryId: catId, basePrice: '1' },
        })
      ).status,
    ).toBe(201)
    await assertInvariants(T.t.pool)
  })

  it('đổi giá → txid đổi (máy bán nhận được thay đổi)', async () => {
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: 'Sữa tươi', categoryId: catId, basePrice: '8000' },
      })
    ).body
    const t1 = (await T.t.pool.query(`SELECT txid::text FROM products WHERE id = $1`, [p.id])).rows[0].txid
    await T.api('PUT', '/api/v1/catalog/price-books/GENERAL/items', {
      ...H(),
      body: [{ productId: p.id, price: '8500' }],
    })
    const t2 = (await T.t.pool.query(`SELECT txid::text FROM products WHERE id = $1`, [p.id])).rows[0].txid
    expect(BigInt(t2)).toBeGreaterThan(BigInt(t1))
    const hist = await T.t.pool.query(
      `SELECT old_price::text, new_price::text FROM price_history WHERE product_id = $1 ORDER BY id`,
      [p.id],
    )
    expect(hist.rows.map((x) => [x.old_price, x.new_price])).toEqual([
      [null, '8000.0000'],
      ['8000.0000', '8500.0000'],
    ])
  })
})

describe('Nhóm hàng', () => {
  it('tối đa 3 cấp; chỉ xóa nhóm rỗng', async () => {
    const c1 = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Thực phẩm' } }))
      .body.id
    const c2 = (
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Khô', parentId: c1 } })
    ).body.id
    const c3 = (
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Mì', parentId: c2 } })
    ).body.id
    const c4 = await T.api('POST', '/api/v1/catalog/categories', {
      ...H(),
      body: { name: 'Quá sâu', parentId: c3 },
    })
    expect(c4.body.code).toBe('VALIDATION_FAILED')
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Mì gói', categoryId: c3, basePrice: '4000' },
    })
    expect((await T.api('DELETE', `/api/v1/catalog/categories/${c2}`, H())).body.code).toBe('ENTITY_IN_USE')
    const tree = await T.api('GET', '/api/v1/catalog/categories', H())
    const tp = tree.body.find((x: any) => x.name === 'Thực phẩm')
    expect(tp.children[0].children[0]).toMatchObject({ name: 'Mì', level: 3, productCount: 1 })
    // Lọc theo nhóm cha lấy cả hàng ở nhóm con.
    const list = await T.api('GET', `/api/v1/catalog/products?categoryId=${c1}`, H())
    expect(list.body.items.map((x: any) => x.name)).toEqual(['Mì gói'])
  })
})

describe('Bảng giá (02 B2)', () => {
  it('Giá sỉ = giá chung − 10%, làm tròn nghìn, tự cập nhật → giá chung 25.000 thành giá sỉ 23.000 (nghiệm thu 1)', async () => {
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: 'Dầu ăn 1L', categoryId: catId, basePrice: '20000' },
      })
    ).body
    const b = await T.api('POST', '/api/v1/catalog/price-books', {
      ...H(),
      body: {
        name: 'Giá sỉ',
        baseSource: 'GENERAL',
        formulaType: 'PERCENT',
        formulaValue: '-10',
        rounding: 'THOUSAND',
        autoUpdate: true,
        autoAddProducts: true,
      },
    })
    expect(b.status).toBe(201)
    expect(b.body.formulaLevel).toBe(1)
    await flush()
    let prices = await PriceQuery.getPrices(T.t.pool, b.body.id, [p.id])
    expect(prices.get(p.id)!.toString()).toBe('18000')
    await T.api('PUT', '/api/v1/catalog/price-books/GENERAL/items', {
      ...H(),
      body: [{ productId: p.id, price: '25000' }],
    })
    await flush()
    prices = await PriceQuery.getPrices(T.t.pool, b.body.id, [p.id])
    expect(prices.get(p.id)!.toString()).toBe('23000')
    expect((await T.api('GET', `/api/v1/catalog/price-books/${b.body.id}`, H())).body.isUpdating).toBe(false)
    // Hàng mới tạo cũng tự vào bảng giá sỉ.
    const q = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: 'Nước mắm', categoryId: catId, basePrice: '31000' },
      })
    ).body
    await flush()
    expect((await PriceQuery.getPrices(T.t.pool, b.body.id, [q.id])).get(q.id)!.toString()).toBe('28000')
  })

  it('vòng lặp công thức → lỗi; bảng lấy từ bảng cấp 2 → lỗi (nghiệm thu 6)', async () => {
    const A = (
      await T.api('POST', '/api/v1/catalog/price-books', {
        ...H(),
        body: { name: 'A', baseSource: 'GENERAL', formulaType: 'AMOUNT', formulaValue: '1000' },
      })
    ).body
    const B = (
      await T.api('POST', '/api/v1/catalog/price-books', {
        ...H(),
        body: { name: 'B', baseSource: 'PRICEBOOK', basePriceBookId: A.id },
      })
    ).body
    expect(B.formulaLevel).toBe(2)
    const loop = await T.api('PUT', `/api/v1/catalog/price-books/${A.id}`, {
      ...H(),
      body: { name: 'A', baseSource: 'PRICEBOOK', basePriceBookId: B.id },
    })
    expect(loop.body.code).toBe('VALIDATION_FAILED')
    expect(loop.body.message).toMatch(/vòng lặp/)
    const C = await T.api('POST', '/api/v1/catalog/price-books', {
      ...H(),
      body: { name: 'C', baseSource: 'PRICEBOOK', basePriceBookId: B.id },
    })
    expect(C.body.code).toBe('VALIDATION_FAILED')
    expect(C.body.message).toMatch(/2 cấp/)
    // Xóa bảng đang là nguồn → chặn.
    expect((await T.api('DELETE', `/api/v1/catalog/price-books/${A.id}`, H())).body.code).toBe(
      'ENTITY_IN_USE',
    )
    // Nguồn giá vốn không dùng tự cập nhật.
    const cost = await T.api('POST', '/api/v1/catalog/price-books', {
      ...H(),
      body: { name: 'Theo vốn', baseSource: 'COST', autoUpdate: true },
    })
    expect(cost.body.code).toBe('VALIDATION_FAILED')
  })

  it('sửa / bỏ dòng giá: bỏ dòng sinh tombstone cho máy bán; so sánh song song; hàng bán dưới vốn', async () => {
    const book = (
      await T.api('POST', '/api/v1/catalog/price-books', {
        ...H(),
        body: { name: 'Khuyến mãi', scopes: [{ type: 'BRANCH', id: T.ids.b1 }] },
      })
    ).body
    const p = (await T.api('GET', '/api/v1/catalog/products?q=8930000000017', H())).body.items[0]
    await T.api('POST', `/api/v1/catalog/price-books/${book.id}/items/add`, {
      ...H(),
      body: { productIds: [p.id] },
    })
    expect((await PriceQuery.getPrices(T.t.pool, book.id, [p.id])).get(p.id)!.toString()).toBe('5000')
    await T.api('PUT', `/api/v1/catalog/price-books/${book.id}/items`, {
      ...H(),
      body: [{ productId: p.id, price: '3000' }],
    })
    const below = await T.api('GET', `/api/v1/catalog/price-books/${book.id}/items?belowCost=true`, H())
    expect(below.body.items.map((x: any) => x.productId)).toEqual([p.id]) // 3.000 < giá vốn 4.000
    const cmp = await T.api(
      'GET',
      `/api/v1/catalog/price-books/compare?ids=GENERAL,${book.id}&q=${p.code.toLowerCase()}`,
      H(),
    )
    expect(cmp.body.items[0].prices).toEqual({ GENERAL: '5000.0000', [book.id]: '3000.0000' })
    await T.api('PUT', `/api/v1/catalog/price-books/${book.id}/items`, {
      ...H(),
      body: [{ productId: p.id, price: null }],
    })
    const tomb = await T.t.pool.query(
      `SELECT 1 FROM sync_tombstones WHERE entity = 'price_book_items' AND entity_key->>'product_id' = $1`,
      [p.id],
    )
    expect(tomb.rowCount).toBe(1)
    const meta = (await T.api('GET', `/api/v1/catalog/price-books/${book.id}`, H())).body
    expect(meta.scopes).toEqual([{ type: 'BRANCH', id: T.ids.b1 }])
  })
})

async function xlsx(rows: (string | number)[][]): Promise<Blob> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Hàng hóa')
  ws.addRow([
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
  ])
  for (const r of rows) ws.addRow(r)
  return new Blob([await wb.xlsx.writeBuffer()])
}
async function upload(blob: Blob, mode = 'STOP', extra = '') {
  const fd = new FormData()
  fd.append('file', blob, 'hang.xlsx')
  const r = await fetch(`${T.base}/api/v1/catalog/products/import?duplicate=${mode}${extra}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
    body: fd,
  })
  return { status: r.status, body: await r.json() }
}

describe('Import / export Excel', () => {
  it('KV-054: "Cập nhật mô tả?" chọn Không → hàng đã có giữ mô tả cũ', async () => {
    const row = (d: string) => [
      'IMPD01',
      '',
      'Hàng mô tả',
      'Đồ uống',
      '',
      'Hàng hóa',
      'Cái',
      '1000',
      '',
      '',
      '',
      d,
      1,
      '',
      '',
    ]
    expect((await upload(await xlsx([row('Mô tả A')]))).status).toBe(200)
    const desc = async () => {
      const p = (await T.api('GET', '/api/v1/catalog/products?q=impd01', H())).body.items[0]
      return (await T.api('GET', `/api/v1/catalog/products/${p.id}`, H())).body.description
    }
    expect(await desc()).toBe('Mô tả A')
    const keep = await upload(await xlsx([row('Mô tả B')]), 'STOP', '&updateDescription=false')
    expect(keep.status, JSON.stringify(keep.body)).toBe(200)
    expect(await desc()).toBe('Mô tả A')
    expect((await upload(await xlsx([row('Mô tả B')]))).status).toBe(200)
    expect(await desc()).toBe('Mô tả B')
  })

  it('nhập hàng mới + đơn vị quy đổi + nhóm nhiều cấp; xuất ra đọc lại được', async () => {
    const r = await upload(
      await xlsx([
        [
          'IMP001',
          '8931111111111',
          'Bia lon',
          'Đồ uống>>Bia',
          'Hãng B',
          'Hàng hóa',
          'Lon',
          '12.000',
          '10',
          '',
          '',
          '',
          1,
          '',
          '',
        ],
        [
          'IMP002',
          '',
          'Bia lon',
          'Đồ uống>>Bia',
          'Hãng B',
          'Hàng hóa',
          'Thùng',
          280000,
          '10',
          '',
          '',
          '',
          1,
          'IMP001',
          24,
        ],
        ['', '', 'Đá viên', 'Đồ uống', '', 'Hàng hóa', 'Bịch', '0,5', '', '', '', '', 0, '', ''],
      ]),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body).toMatchObject({ created: 3, updated: 0, rows: 3 })
    const lon = (await T.api('GET', '/api/v1/catalog/products?q=imp001', H())).body.items[0]
    expect(lon).toMatchObject({ basePrice: '12000.0000', categoryName: 'Bia', brandName: 'Hãng B' })
    expect(lon.units).toMatchObject([
      { code: 'IMP002', unitName: 'Thùng', conversionValue: '24.0000', basePrice: '280000.0000' },
    ])
    const da = (
      await T.api('GET', `/api/v1/catalog/products?q=${encodeURIComponent('đá viên')}&status=ALL`, H())
    ).body.items[0]
    expect(da).toMatchObject({ status: 'INACTIVE', basePrice: '0.5000' })
    const ex = await fetch(`${T.base}/api/v1/catalog/products/export?ids=${lon.id}`, {
      headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
    })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await ex.arrayBuffer())
    const rows = wb.worksheets[0]!.getSheetValues().slice(2) as unknown as (string | undefined)[][]
    expect(rows.map((x) => [x[1], x[3], x[7], x[8], x[14], x[15]])).toEqual([
      ['IMP001', 'Bia lon', 'Lon', '12000', '', ''],
      ['IMP002', 'Bia lon', 'Thùng', '280000', 'IMP001', '24'],
    ])
  })

  it('5.000 dòng có 3 dòng trùng mã khác tên + "Báo lỗi và dừng" → không dòng nào được ghi (nghiệm thu 2)', async () => {
    const before = (await T.t.pool.query(`SELECT count(*)::int AS n FROM products`)).rows[0].n
    const rows: (string | number)[][] = []
    for (let i = 1; i <= 5000; i++)
      rows.push([
        `BULK${String(i).padStart(5, '0')}`,
        '',
        `Hàng ${i}`,
        'Nhập lô',
        '',
        'Hàng hóa',
        'Cái',
        1000 + i,
        '',
        '',
        '',
        '',
        1,
        '',
        '',
      ])
    rows[10]![0] = 'IMP001' // đã có tên "Bia lon"
    rows[2000]![0] = 'IMP002'
    rows[4999]![0] = 'IMP001X'
    rows[4998]![0] = 'IMP001X' // trùng trong file
    const r = await upload(await xlsx(rows))
    expect(r.status).toBe(400)
    expect(r.body.code).toBe('VALIDATION_FAILED')
    expect(r.body.details.errors.map((e: any) => e.row)).toEqual([12, 2002, 5001])
    expect((await T.t.pool.query(`SELECT count(*)::int AS n FROM products`)).rows[0].n).toBe(before)
    expect((await T.t.pool.query(`SELECT 1 FROM categories WHERE name = 'Nhập lô'`)).rowCount).toBe(0)
  }, 120_000)

  it('5.000 dòng hợp lệ nhập trong 1 lần', async () => {
    const rows: (string | number)[][] = []
    for (let i = 1; i <= 5000; i++)
      rows.push([
        `OK${String(i).padStart(5, '0')}`,
        `77${String(i).padStart(11, '0')}`,
        `Hàng tốt ${i}`,
        'Nhập lô 2>>Con',
        'Hãng C',
        'Hàng hóa',
        'Cái',
        1000 + i,
        '8',
        '',
        '',
        '',
        1,
        '',
        '',
      ])
    const t0 = Date.now()
    const r = await upload(await xlsx(rows))
    expect(r.status, JSON.stringify(r.body).slice(0, 300)).toBe(200)
    expect(r.body).toMatchObject({ created: 5000, updated: 0 })
    console.log(`import 5000 dòng: ${Date.now() - t0} ms`)
    expect(
      (await T.t.pool.query(`SELECT count(*)::int AS n FROM products WHERE code LIKE 'OK%'`)).rows[0].n,
    ).toBe(5000)
  }, 180_000)

  it('"Thay tên cũ bằng tên mới" → đổi tên hàng có sẵn', async () => {
    const r = await upload(
      await xlsx([
        [
          'IMP001',
          '',
          'Bia lon 330ml',
          'Đồ uống>>Bia',
          '',
          'Hàng hóa',
          'Lon',
          '12500',
          '',
          '',
          '',
          '',
          1,
          '',
          '',
        ],
      ]),
      'REPLACE_NAME',
    )
    expect(r.body).toMatchObject({ created: 0, updated: 1 })
    const lon = (await T.api('GET', '/api/v1/catalog/products?q=imp001', H())).body.items[0]
    expect(lon).toMatchObject({ name: 'Bia lon 330ml', basePrice: '12500.0000' })
    expect(lon.units).toHaveLength(1)
  })
})

describe('Gói 1 — ảnh hàng (hiện ở máy bán)', () => {
  it('tải ảnh PNG → có đường dẫn, xem được không cần đăng nhập, áp cho đơn vị quy đổi; liên kết https; bỏ ảnh', async () => {
    process.env.ANH_DIR = join(tmpdir(), `anh-${Date.now()}`)
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: {
          name: 'Hàng có ảnh',
          categoryId: catId,
          basePrice: '1000',
          units: [{ unitName: 'Lốc', conversionValue: '6', basePrice: '6000' }],
        },
      })
    ).body
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    )
    const fd = new FormData()
    fd.append('file', new Blob([png], { type: 'image/png' }), 'a.png')
    const up = await fetch(`${T.base}/api/v1/catalog/products/${p.id}/image`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
      body: fd,
    })
    const body = (await up.json()) as any
    expect(up.status, JSON.stringify(body)).toBe(200)
    expect(body.imageUrl).toMatch(/^\/api\/v1\/catalog\/anh\/[0-9a-f-]{36}\.png$/)
    const img = await fetch(`${T.base}${body.imageUrl}`)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await img.arrayBuffer()).equals(png)).toBe(true)
    const units = (await T.t.pool.query(`SELECT image_url FROM products WHERE master_unit_id = $1`, [p.id]))
      .rows
    expect(units.map((u) => u.image_url)).toEqual([body.imageUrl])
    // Sai loại file / tên lạ.
    const fd2 = new FormData()
    fd2.append('file', new Blob(['x'], { type: 'text/plain' }), 'a.txt')
    const bad = await fetch(`${T.base}/api/v1/catalog/products/${p.id}/image`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
      body: fd2,
    })
    expect(((await bad.json()) as any).code).toBe('VALIDATION_FAILED')
    // CR-044: khai image/png nhưng nội dung không phải ảnh → chặn (kiểm byte đầu tệp).
    const fd3 = new FormData()
    fd3.append('file', new Blob(['<html>không phải ảnh</html>'], { type: 'image/png' }), 'gia.png')
    const fake = await fetch(`${T.base}/api/v1/catalog/products/${p.id}/image`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
      body: fd3,
    })
    expect(((await fake.json()) as any).code).toBe('VALIDATION_FAILED')
    expect((await fetch(`${T.base}/api/v1/catalog/anh/..%2F..%2Fetc%2Fpasswd`)).status).toBe(404)
    // Liên kết https; đường dẫn khác bị từ chối; bỏ ảnh.
    const link = await T.api('PUT', `/api/v1/catalog/products/${p.id}/image`, {
      ...H(),
      body: { imageUrl: 'https://anh.vidu.vn/a.jpg' },
    })
    expect(link.body.imageUrl).toBe('https://anh.vidu.vn/a.jpg')
    const http = await T.api('PUT', `/api/v1/catalog/products/${p.id}/image`, {
      ...H(),
      body: { imageUrl: 'javascript:alert(1)' },
    })
    expect(http.status).toBe(400)
    const off = await T.api('PUT', `/api/v1/catalog/products/${p.id}/image`, {
      ...H(),
      body: { imageUrl: null },
    })
    expect(off.body.imageUrl).toBeNull()
  })
})
