/**
 * Dữ liệu demo (S02): 2 chi nhánh, 3 kho, 20 hàng (có hàng cân, hàng nhiều đơn vị), 3 NCC,
 * 5 khách mỗi chi nhánh, tài khoản: quản trị, quản lý chi nhánh, thu ngân.
 * Không tạo tồn kho (tồn chỉ sinh qua bộ ghi sổ — S04/S09). Chạy lại: bỏ qua nếu đã có dữ liệu.
 */
import { hash } from '@node-rs/argon2'
import pg from 'pg'
import { v7 as uuid } from 'uuid'
import { fileURLToPath } from 'node:url'
import { PERMISSIONS, PERMISSION_GRANTS_FROM, formatCode } from '@kiot/contracts'

export const DEMO_PASSWORD = '123456'

type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>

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
    const all = [...PERMISSIONS] as string[]
    // CR-054: hủy / sửa chứng từ đã hoàn thành mặc định chỉ Chủ cửa hàng (chủ tự cấp quyền hủy cho ai cần).
    const ownerOnly = [
      'platform.txn_time.change',
      'platform.period_lock.manage',
      'platform.doc_cancel.own_shift',
      'platform.doc_cancel.within_7_days',
      'platform.doc_cancel.any_age',
    ]
    const managerPerms = all.filter(
      (p) =>
        !ownerOnly.includes(p) &&
        !p.startsWith('platform.role') &&
        p !== 'platform.settings.update' &&
        p !== 'partners.customer.other_staff', // chế độ người phụ trách: chỉ khách của mình (CR-050)
    )
    const cashierPerms = [
      'sales.invoice.view',
      'sales.invoice.create',
      'sales.invoice.cancel',
      'sales.invoice.reprint',
      'sales.return.view',
      'sales.return.create',
      'sales.order.view',
      'sales.order.create',
      'partners.customer.view',
      'partners.customer.create',
      'catalog.product.view',
      'report.end_of_day.sales',
      'report.end_of_day.cash',
      'report.end_of_day.products',
      'report.end_of_day.summary',
      'cashbook.fund.view',
    ]
    const roles = [
      { id: uuid(), name: 'Quản trị', perms: all.filter((p) => !ownerOnly.includes(p)) },
      { id: uuid(), name: 'Quản lý chi nhánh', perms: managerPerms },
      { id: uuid(), name: 'Thu ngân', perms: cashierPerms },
      {
        id: uuid(),
        name: 'Nhân viên kho',
        perms: all.filter(
          (p) =>
            // CR-054: nhân viên kho lập phiếu tạm; xuất hủy / xuất nội bộ / cân bằng kho cần người duyệt.
            ![
              'inventory.disposal.approve',
              'inventory.internal_issue.approve',
              'inventory.stocktake.complete',
            ].includes(p) &&
            (p.startsWith('inventory.') ||
              p.startsWith('purchasing.receipt') ||
              p === 'catalog.product.view'),
        ),
      },
    ]
    for (const r of roles) {
      // CR-050: quyền tách từ quyền đang có (xem SĐT ← xem khách, xem tồn ← xem hàng…) — như migration 0028.
      for (const [to, from] of Object.entries(PERMISSION_GRANTS_FROM))
        if (from?.every((k) => r.perms.includes(k)) && !r.perms.includes(to)) r.perms.push(to)
      await q(`INSERT INTO roles(id, name, is_system) VALUES ($1,$2,true)`, [r.id, r.name])
      for (const p of r.perms)
        await q(`INSERT INTO role_permissions(role_id, permission_key) VALUES ($1,$2)`, [r.id, p])
    }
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
    const vt = [
      ['Thu tiền bán hàng', 'IN', 'SALE'],
      ['Thu nợ khách', 'IN', 'DEBT_COLLECTION'],
      ['Số dư đầu kỳ', 'IN', 'OPENING_BALANCE'],
      ['Thu khác', 'IN', null],
      ['Chi trả NCC', 'OUT', 'SUPPLIER_PAYMENT'],
      ['Chi trả hàng khách', 'OUT', 'REFUND'],
      ['Chuyển/Rút', 'OUT', 'BANK_DEPOSIT'],
      ['Chuyển quỹ nội bộ', 'OUT', 'FUND_TRANSFER'],
      ['Chi phí điện nước', 'OUT', null],
      ['Chi phí thuê mặt bằng', 'OUT', null],
      ['Lương', 'OUT', null],
      ['Chi khác', 'OUT', null],
    ] as const
    for (const [name, dir, sys] of vt)
      await q(
        `INSERT INTO cash_voucher_types(id, name, direction, system_code, default_business_result) VALUES ($1,$2,$3,$4,$5)`,
        [uuid(), name, dir, sys, sys === null],
      )

    // Danh mục khác
    for (const [n, c] of [
      ['Hết hạn', 'EXPIRED'],
      ['Hỏng vỡ', 'BROKEN'],
      ['Lỗi NSX', 'DEFECT'],
      ['Mất mát', 'LOST'],
      ['Thiếu khi chuyển hàng', 'TRANSFER_SHORTAGE'],
      ['Khác', 'OTHER'],
    ])
      await q(`INSERT INTO disposal_reasons(id, name, system_code) VALUES ($1,$2,$3)`, [uuid(), n, c])
    for (const n of ['Văn phòng phẩm', 'Quà tặng khách', 'Marketing', 'Dùng thử'])
      await q(`INSERT INTO internal_issue_types(id, name) VALUES ($1,$2)`, [uuid(), n])
    await q(`INSERT INTO sale_channels(id, name, is_default) VALUES ($1,'Bán trực tiếp',true)`, [uuid()])
    await q(
      `INSERT INTO purchase_cost_types(id, code, name, kind, value, auto_apply, refundable) VALUES ($1,'VC','Vận chuyển','SUPPLIER',0,false,true)`,
      [uuid()],
    )

    // Thiết lập mặc định (01-csdl-gd1 §14)
    const settings: Record<string, unknown> = {
      code_rule: 'SEQUENTIAL',
      return_days: 7,
      return_overdue_rule: 'BLOCK', // CR-054
      allow_sell_reserved: false,
      print_quote: true,
      confirm_before_pay: false,
      surcharge_enabled: true,
      debt_limit_mode: 'WARN',
      block_cash_overdraft: false,
      vat_enabled: false,
      vat_entity_type: 'ENTERPRISE',
      vat_method: 'DEDUCTION',
      vat_default_rate: 8,
      price_includes_vat: true,
      lot_tracking_enabled: false,
      serial_tracking_enabled: false,
      purchase_cost_enabled: true,
      shift_open_time_editable: false,
      product_group_scope_enabled: false,
      owner_manager_mode: false,
      transfer_overdue_days: 3,
      shift_diff_threshold: 50000,
      period_lock_monthly: true,
      // Dữ liệu demo / test: không bắt buộc SĐT khi tạo khách (mặc định thật bắt buộc SĐT — chủ dự án 05/12).
      customer_required_fields: [],
    }
    for (const [k, v] of Object.entries(settings))
      await q(`INSERT INTO settings(id, scope, key, value) VALUES ($1,'SYSTEM',$2,$3)`, [
        uuid(),
        k,
        JSON.stringify(v),
      ])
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
      // CR-063: hàng cân (kg) được bán số lượng lẻ.
      if (unit === 'kg') await q(`UPDATE products SET allow_fraction_qty = true WHERE id = $1`, [id])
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

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  seed(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot', console.log).catch(
    (e) => {
      console.error(e)
      process.exit(1)
    },
  )
}
