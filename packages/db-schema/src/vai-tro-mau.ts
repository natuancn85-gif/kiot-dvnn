/**
 * Vai trò mẫu dùng chung: dữ liệu demo (seed.ts) và khởi tạo cửa hàng mới (khoi-tao.ts — TM2).
 * Tách file riêng: seed.ts tự chạy khi là file chính (kiểm argv) — gói chung vào 1 file chạy (bản Windows) sẽ chạy nhầm.
 */
import type pg from 'pg'
import { v7 as uuid } from 'uuid'
import { PERMISSIONS, PERMISSION_GRANTS_FROM } from '@kiot/contracts'

export type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>

/** Vai trò mẫu (Quản trị, Quản lý chi nhánh, Thu ngân, Nhân viên kho) — dùng chung cho dữ liệu demo và khởi tạo cửa hàng mới (TM2). */
export async function insertDefaultRoles(q: Q): Promise<{ id: string; name: string; perms: string[] }[]> {
  const all = [...PERMISSIONS] as string[]
  const ownerOnly = ['platform.txn_time.change', 'platform.period_lock.manage']
  const managerPerms = all.filter(
    (p) =>
      !ownerOnly.includes(p) &&
      !p.startsWith('platform.role') &&
      p !== 'platform.settings.update' &&
      p !== 'platform.doc_cancel.any_age' && // quản lý: hủy trong 7 ngày (QĐ-11)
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
          p.startsWith('inventory.') || p.startsWith('purchasing.receipt') || p === 'catalog.product.view',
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
  return roles
}

/** Danh mục gốc toàn hệ thống: loại thu chi, lý do xuất hủy, loại xuất nội bộ, kênh bán, chi phí nhập, thiết lập mặc định. */
export async function insertBaseData(q: Q, o: { demo: boolean }): Promise<void> {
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
    return_overdue_rule: 'WARN',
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
    ...(o.demo ? { customer_required_fields: [] } : {}),
  }
  for (const [k, v] of Object.entries(settings))
    await q(`INSERT INTO settings(id, scope, key, value) VALUES ($1,'SYSTEM',$2,$3)`, [
      uuid(),
      k,
      JSON.stringify(v),
    ])
}
