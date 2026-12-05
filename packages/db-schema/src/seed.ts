/**
 * Dữ liệu demo (S02): 2 chi nhánh, 3 kho, 20 hàng (có hàng cân, hàng nhiều đơn vị), 3 NCC,
 * 5 khách mỗi chi nhánh, tài khoản: quản trị, quản lý chi nhánh, thu ngân.
 * Không tạo tồn kho (tồn chỉ sinh qua bộ ghi sổ — S04/S09). Chạy lại: bỏ qua nếu đã có dữ liệu.
 */
import { hash } from '@node-rs/argon2'
import pg from 'pg'
import { v7 as uuid } from 'uuid'
import { fileURLToPath } from 'node:url'
import { formatCode } from '@kiot/contracts'

export const DEMO_PASSWORD = '123456'

import { type Q, insertBaseData, insertDefaultRoles } from './vai-tro-mau'

async function code(q: Q, seq: string, prefix: string): Promise<string> {
  const { rows } = await q(`SELECT nextval('${seq}') AS n`)
  return formatCode(prefix, rows[0].n)
}

export async function seed(databaseUrl: string, log: (m: string) => void = () => {}): Promise<boolean> {
  const client = new pg.Client({ connectionString: databaseUrl })
  await client.connect()
  const q: Q = (sql, params) => client.query(sql, params as unknown[])
  try {
    const exists = await q('SELECT 1 FROM branches LIMIT 1')
    if (exists.rowCount) {
      log('Đã có dữ liệu — bỏ qua seed')
      return false
    }
    await q('BEGIN')
    const pw = await hash(DEMO_PASSWORD)

    // Người dùng
    const admin = uuid(),
      manager = uuid(),
      cashier = uuid()
    await q(
      `INSERT INTO users(id, username, password_hash, display_name, is_owner) VALUES
      ($1,'admin',$4,'Chủ cửa hàng',true), ($2,'quanly',$4,'Quản lý CN1',false), ($3,'thungan',$4,'Thu ngân CN1',false)`,
      [admin, manager, cashier, pw],
    )

    // Chi nhánh, kho
    const b1 = uuid(),
      b2 = uuid()
    await q(
      `INSERT INTO branches(id, code, name, address, created_by) VALUES
      ($1,'CN1','Chi nhánh 1 - Trung tâm','12 Lê Lợi',$3), ($2,'CN2','Chi nhánh 2 - Chợ','45 Trần Hưng Đạo',$3)`,
      [b1, b2, admin],
    )
    const w11 = uuid(),
      w12 = uuid(),
      w21 = uuid()
    await q(
      `INSERT INTO warehouses(id, branch_id, code, name, is_default, allows_direct_sale) VALUES
      ($1,$4,'K1','Kho bán hàng',true,true), ($2,$4,'K2','Kho dự trữ',false,false), ($3,$5,'K1','Kho chính',true,true)`,
      [w11, w12, w21, b1, b2],
    )

    // Vai trò mẫu
    const roles = await insertDefaultRoles(q)
    const [rAdmin, rManager, rCashier] = roles
    await q(
      `INSERT INTO user_branch_roles(user_id, branch_id, role_id) VALUES
      ($1,$4,$5), ($1,$6,$5), ($2,$4,$7), ($3,$4,$8)`,
      [admin, manager, cashier, b1, rAdmin!.id, b2, rManager!.id, rCashier!.id],
    )

    // Quỹ, loại thu chi
    for (const [b, n] of [
      [b1, 'CN1'],
      [b2, 'CN2'],
    ] as const)
      await q(`INSERT INTO cash_funds(id, type, branch_id, name) VALUES ($1,'CASH',$2,$3)`, [
        uuid(),
        b,
        `Tiền mặt ${n}`,
      ])
    const bank = uuid()
    await q(
      `INSERT INTO cash_funds(id, type, name, bank_name, account_number, account_name) VALUES
      ($1,'BANK','Vietcombank chính','Vietcombank','0123456789','CONG TY DEMO')`,
      [bank],
    )
    await q(`INSERT INTO cash_fund_branches(fund_id, branch_id) VALUES ($1,$2),($1,$3)`, [bank, b1, b2])
    await insertBaseData(q, { demo: true })

    // Ca làm việc (shift_required) mặc định tắt — chủ dự án 03/12: bán không cần mở / kết ca, giống KiotViet.
    for (const b of [b1, b2]) {
      await q(
        `INSERT INTO settings(id, scope, branch_id, key, value) VALUES ($1,'BRANCH',$2,'cash_rounding','"NONE"')`,
        [uuid(), b],
      )
    }

    // Nhóm hàng
    const cats: Record<string, string> = {}
    for (const n of ['Đồ uống', 'Bánh kẹo', 'Gia vị', 'Rau củ quả', 'Hóa mỹ phẩm']) {
      cats[n] = uuid()
      await q(`INSERT INTO categories(id, name, level) VALUES ($1,$2,1)`, [cats[n], n])
    }
    const brand = uuid()
    await q(`INSERT INTO brands(id, name) VALUES ($1,'Thương hiệu Việt')`, [brand])

    // 20 hàng: [tên, nhóm, đơn vị, giá, mã vạch, đơn vị quy đổi?]
    type P = [string, string, string, string, string | null, [string, string, string][]?]
    const items: P[] = [
      [
        'Nước suối 500ml',
        'Đồ uống',
        'chai',
        '5000',
        '8930000000011',
        [
          ['lốc', '6', '28000'],
          ['thùng', '24', '105000'],
        ],
      ],
      ['Nước ngọt có ga 330ml', 'Đồ uống', 'lon', '10000', '8930000000028', [['thùng', '24', '220000']]],
      ['Trà xanh 455ml', 'Đồ uống', 'chai', '10000', '8930000000035'],
      [
        'Sữa tươi 180ml',
        'Đồ uống',
        'hộp',
        '7500',
        '8930000000042',
        [
          ['lốc', '4', '29000'],
          ['thùng', '48', '340000'],
        ],
      ],
      ['Cà phê hòa tan 16g', 'Đồ uống', 'gói', '3500', '8930000000059', [['hộp', '20', '65000']]],
      ['Bánh quy bơ 200g', 'Bánh kẹo', 'hộp', '35000', '8930000000066'],
      ['Kẹo dẻo trái cây', 'Bánh kẹo', 'gói', '12000', '8930000000073'],
      ['Snack khoai tây 52g', 'Bánh kẹo', 'gói', '11000', '8930000000080'],
      ['Mì gói tôm chua cay', 'Gia vị', 'gói', '4500', '8930000000097', [['thùng', '30', '128000']]],
      ['Nước mắm 500ml', 'Gia vị', 'chai', '32000', '8930000000103'],
      ['Dầu ăn 1 lít', 'Gia vị', 'chai', '52000', '8930000000110'],
      ['Đường trắng 1kg', 'Gia vị', 'gói', '24000', '8930000000127'],
      ['Muối i-ốt 500g', 'Gia vị', 'gói', '6000', '8930000000134'],
      ['Gạo thơm (cân)', 'Rau củ quả', 'kg', '22000', null],
      ['Cà chua (cân)', 'Rau củ quả', 'kg', '18500', null],
      ['Táo nhập khẩu (cân)', 'Rau củ quả', 'kg', '65000', null],
      ['Thịt heo xay (cân)', 'Rau củ quả', 'kg', '120000', null],
      ['Nước rửa chén 750g', 'Hóa mỹ phẩm', 'chai', '29000', '8930000000141'],
      ['Bột giặt 800g', 'Hóa mỹ phẩm', 'gói', '45000', '8930000000158'],
      ['Kem đánh răng 180g', 'Hóa mỹ phẩm', 'tuýp', '33000', '8930000000165'],
    ]
    for (const [name, cat, unit, price, barcode, units] of items) {
      const id = uuid()
      await q(
        `INSERT INTO products(id, code, barcode, name, full_name, category_id, brand_id, unit_name, base_price, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          await code(q, 'seq_code_sp', 'SP'),
          barcode,
          name,
          `${name} (${unit})`,
          cats[cat],
          brand,
          unit,
          price,
          admin,
        ],
      )
      for (const [u, conv, p] of units ?? [])
        await q(
          `INSERT INTO products(id, code, name, full_name, category_id, brand_id, master_unit_id, unit_name, conversion_value, base_price, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            uuid(),
            await code(q, 'seq_code_sp', 'SP'),
            name,
            `${name} (${u})`,
            cats[cat],
            brand,
            id,
            u,
            conv,
            p,
            admin,
          ],
        )
    }

    // NCC (theo chi nhánh — QĐ-09)
    const sups = [
      ['Công ty Nước giải khát Miền Nam', '0281111111', b1],
      ['Đại lý Bánh kẹo Hòa Bình', '0282222222', b1],
      ['Vựa rau Đà Lạt', '0283333333', b2],
    ] as const
    for (const [n, ph, b] of sups)
      await q(`INSERT INTO suppliers(id, code, branch_id, name, phone) VALUES ($1,$2,$3,$4,$5)`, [
        uuid(),
        await code(q, 'seq_code_ncc', 'NCC'),
        b,
        n,
        ph,
      ])

    // Khách (5 mỗi chi nhánh); cùng 1 SĐT có ở cả 2 chi nhánh (QĐ-09)
    const names = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Văn Cường', 'Phạm Thị Dung', 'Hoàng Văn Em']
    for (const [b, bn] of [
      [b1, 1],
      [b2, 2],
    ] as const)
      for (let i = 0; i < 5; i++)
        await q(`INSERT INTO customers(id, code, branch_id, name, phone) VALUES ($1,$2,$3,$4,$5)`, [
          uuid(),
          await code(q, 'seq_code_kh', 'KH'),
          b,
          `${names[i]} (CN${bn})`,
          i === 0 ? '0901234567' : `09${bn}000000${i}`,
        ])

    // Máy bán demo
    await q(`INSERT INTO devices(id, code, branch_id, name) VALUES ($1,'M001',$2,'Quầy 1 CN1')`, [uuid(), b1])
    await q(`SELECT setval('seq_code_m', 1)`)

    await q('COMMIT')
    log('✔ Đã tạo dữ liệu demo. Tài khoản: admin / quanly / thungan — mật khẩu 123456')
    return true
  } catch (e) {
    await q('ROLLBACK').catch(() => {})
    throw e
  } finally {
    await client.end()
  }
}

// Chạy trực tiếp file này (không phải khi bị import). Kiểm cả tên file: bản Windows gói nhiều module vào 1 file (TM2) —
// import.meta.url của mọi module trong gói đều trùng file đang chạy.
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1] &&
  /(^|[\\/])seed\.(ts|js|mjs)$/.test(process.argv[1])
) {
  seed(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot', console.log).catch(
    (e) => {
      console.error(e)
      process.exit(1)
    },
  )
}
