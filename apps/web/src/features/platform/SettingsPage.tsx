/**
 * Thiết lập cửa hàng (CR-050 bước 5 — bố cục như KiotViet): menu trái theo mục (Hàng hóa, Mua hàng, Đơn hàng…), ô tìm
 * thiết lập, mỗi thiết lập 1 dòng gồm tên + giải thích bên trái, nút bật / ô chọn bên phải. Thiết lập theo chi nhánh hiện
 * cùng trang, ghi rõ "Áp dụng cho chi nhánh …". Chỉ các thiết lập app đã có; quy tắc đã chốt (QĐ) không chỉnh ở đây.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { SettingDto } from '@kiot/api-client'
import { SETTING_DEFS, type SettingKey } from '@kiot/contracts'
import { boDau } from '@kiot/domain-core'
import { Button, Checkbox, ErrorBanner, PageHeader, SelectField, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { clearBranchSettingCache } from '../../lib/use-branch-setting'
import './settings.css'

type SectionKey =
  | 'products'
  | 'purchasing'
  | 'orders'
  | 'customers'
  | 'loyalty'
  | 'cashbook'
  | 'shift'
  | 'inventory'
  | 'tax'
  | 'data'

const SECTIONS: { key: SectionKey; label: string; links?: { to: string; label: string; perm?: string }[] }[] =
  [
    {
      key: 'products',
      label: 'Hàng hóa',
      links: [
        {
          to: '/products',
          label: 'Danh mục hàng hóa, nhóm hàng, thương hiệu, vị trí',
          perm: 'catalog.product.view',
        },
        { to: '/price-books', label: 'Bảng giá', perm: 'catalog.price_book.view' },
      ],
    },
    { key: 'purchasing', label: 'Mua hàng' },
    { key: 'orders', label: 'Đơn hàng' },
    {
      key: 'customers',
      label: 'Khách hàng',
      links: [{ to: '/customer-groups', label: 'Nhóm khách hàng', perm: 'partners.customer.view' }],
    },
    {
      key: 'loyalty',
      label: 'Tích điểm, khuyến mại',
      links: [
        { to: '/promotions', label: 'Chương trình khuyến mại', perm: 'marketing.promotion.view' },
        { to: '/vouchers', label: 'Voucher', perm: 'marketing.voucher.view' },
      ],
    },
    {
      key: 'cashbook',
      label: 'Sổ quỹ',
      links: [{ to: '/cashbook', label: 'Sổ quỹ, tài khoản ngân hàng / ví' }],
    },
    { key: 'shift', label: 'Kết ca' },
    {
      key: 'inventory',
      label: 'Kho hàng',
      links: [{ to: '/settings/warehouses', label: 'Danh sách kho', perm: 'platform.warehouse.view' }],
    },
    {
      key: 'tax',
      label: 'Thuế',
      links: [
        { to: '/accounting/tax-settings', label: 'Thiết lập thuế chi tiết', perm: 'accounting.tax.view' },
      ],
    },
    {
      key: 'data',
      label: 'Chứng từ, dữ liệu',
      links: [{ to: '/settings/print-templates', label: 'Mẫu in', perm: 'platform.print_template.update' }],
    },
  ]

interface Meta {
  section: SectionKey
  label: string
  hint?: string
  options?: Record<string, string>
}

/** Tên + giải thích từng thiết lập (01 A3, như KiotViet). Thứ tự ở đây = thứ tự hiện. */
const META: Record<SettingKey, Meta> = {
  allow_negative_stock: {
    section: 'products',
    label: 'Cho phép giao dịch khi hết tồn kho',
    hint: 'Bật: bán, chuyển hàng, xuất hủy, trả hàng nhập vẫn làm được khi tồn không đủ (tồn âm, tự bù khi nhập).',
  },
  serial_tracking_enabled: {
    section: 'products',
    label: 'Quản lý Serial/IMEI',
    hint: 'Theo dõi từng số Serial/IMEI khi nhập, bán, trả.',
  },
  lot_tracking_enabled: {
    section: 'products',
    label: 'Quản lý Lô – Hạn sử dụng',
    hint: 'Giai đoạn 2 — chưa dùng cho ngành tạp hóa.',
  },
  product_group_scope_enabled: {
    section: 'products',
    label: 'Phân quyền người dùng theo nhóm hàng',
    hint: 'Bật: mỗi người chỉ thấy, tìm và bán hàng thuộc nhóm hàng được chọn ở Người dùng → Phân quyền khác.',
  },
  purchase_cost_enabled: {
    section: 'purchasing',
    label: 'Chi phí nhập hàng',
    hint: 'Ghi thêm chi phí vận chuyển, bốc xếp… vào phiếu nhập để tính vào giá vốn.',
  },
  allow_sell_reserved: {
    section: 'orders',
    label: 'Cho phép bán / chuyển hàng khách đã đặt',
    hint: 'Tắt: số hàng khách đã đặt được giữ lại, không bán / chuyển cho người khác.',
  },
  print_quote: { section: 'orders', label: 'In báo giá từ màn hình bán hàng' },
  confirm_before_pay: {
    section: 'orders',
    label: 'Hiện hộp xác nhận trước khi hoàn thành bán hàng',
  },
  surcharge_enabled: {
    section: 'orders',
    label: 'Thu khác',
    hint: 'Cộng thêm phí dịch vụ, phí giao hàng… vào hóa đơn.',
  },
  cash_rounding: {
    section: 'orders',
    label: 'Làm tròn tiền mặt trên màn hình bán hàng',
    options: { NONE: 'Không làm tròn', HUNDRED: 'Tròn trăm', THOUSAND: 'Tròn nghìn' },
  },
  max_discount_ratio: {
    section: 'orders',
    label: 'Giảm giá tối đa cho người không có quyền giảm giá (%)',
    hint: 'Áp cho người không được tích quyền "Giảm giá hóa đơn". Để 0 = không được giảm giá.',
  },
  return_days: { section: 'orders', label: 'Thời hạn trả hàng (ngày)', hint: 'Tính từ ngày lập hóa đơn.' },
  return_overdue_rule: {
    section: 'orders',
    label: 'Khi trả hàng quá hạn',
    options: { WARN: 'Cảnh báo', BLOCK: 'Không cho trả' },
  },
  txn_time_locked_doc_types: {
    section: 'orders',
    label: 'Không cho phép thay đổi thời gian giao dịch',
    hint: 'Chứng từ được tích không đổi được thời gian giao dịch — kể cả Chủ cửa hàng và chọn giờ bán khi lập hóa đơn.',
    options: {
      HD: 'Hóa đơn',
      TH: 'Trả hàng',
      PN: 'Nhập hàng',
      THN: 'Trả hàng nhập',
      XH: 'Xuất hủy',
      XD: 'Xuất dùng nội bộ',
    },
  },
  owner_manager_mode: {
    section: 'customers',
    label: 'Quản lý khách hàng theo người phụ trách',
    hint: 'Bật: nhân viên chỉ thấy khách mình phụ trách (và khách chưa có người phụ trách), trừ khi được quyền xem khách của nhân viên khác.',
  },
  debt_limit_mode: {
    section: 'customers',
    label: 'Khi khách vượt hạn mức công nợ',
    options: { WARN: 'Cảnh báo', BLOCK: 'Không cho ghi nợ' },
  },
  customer_required_fields: {
    section: 'customers',
    label: 'Thông tin bắt buộc khi tạo khách hàng',
    hint: 'Tên khách luôn bắt buộc. Không áp cho khách nhập từ file và khách tạo trên máy bán khi mất mạng.',
    options: {
      phone: 'Điện thoại',
      email: 'Email',
      gender: 'Giới tính',
      birthDate: 'Ngày sinh',
      address: 'Địa chỉ',
      group: 'Nhóm khách',
    },
  },
  loyalty_enabled: { section: 'loyalty', label: 'Tích điểm cho khách hàng' },
  loyalty_earn_amount: { section: 'loyalty', label: 'Số tiền (đồng) để được 1 điểm' },
  loyalty_redeem_enabled: { section: 'loyalty', label: 'Cho thanh toán bằng điểm' },
  loyalty_point_value: { section: 'loyalty', label: 'Giá trị 1 điểm khi thanh toán (đồng)' },
  loyalty_redeem_min_points: { section: 'loyalty', label: 'Số điểm tối thiểu để đổi' },
  block_cash_overdraft: {
    section: 'cashbook',
    label: 'Không cho chi vượt tồn quỹ tiền mặt',
  },
  shift_required: {
    section: 'shift',
    label: 'Kết ca',
    hint: 'Thu ngân mở ca trước khi bán, cuối ca đếm tiền và bàn giao.',
  },
  shift_open_time_editable: { section: 'shift', label: 'Cho sửa giờ mở ca' },
  shift_diff_threshold: { section: 'shift', label: 'Ngưỡng chênh lệch tiền khi kết ca (đồng)' },
  transfer_overdue_days: {
    section: 'inventory',
    label: 'Số ngày chuyển hàng quá hạn nhận',
    hint: 'Phiếu chuyển chưa nhận sau số ngày này được báo quá hạn.',
  },
  vat_enabled: { section: 'tax', label: 'Thuế VAT' },
  vat_entity_type: {
    section: 'tax',
    label: 'Loại hình',
    options: { ENTERPRISE: 'Doanh nghiệp', HOUSEHOLD: 'Hộ kinh doanh' },
  },
  vat_method: {
    section: 'tax',
    label: 'Phương pháp tính thuế',
    options: { DEDUCTION: 'Khấu trừ', DIRECT: 'Trực tiếp' },
  },
  vat_default_rate: { section: 'tax', label: 'Thuế suất mặc định (%)' },
  price_includes_vat: { section: 'tax', label: 'Giá bán đã gồm thuế' },
  code_rule: {
    section: 'data',
    label: 'Quy tắc mã giao dịch',
    options: {
      SEQUENTIAL: 'Tuần tự (HD000123)',
      TIME: 'Theo thời gian (HD261129000123)',
      RANDOM: 'Ngẫu nhiên',
    },
  },
  period_lock_monthly: { section: 'data', label: 'Nhắc khóa sổ hàng tháng' },
}

const ORDER = Object.keys(META) as SettingKey[]

interface Row {
  key: SettingKey
  scope: 'SYSTEM' | 'BRANCH'
  value: unknown
}

function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`w-set__switch${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

export function SettingsPage() {
  const s = useSession()
  const toast = useToast()
  const branch = s.me?.branches.find((b) => b.id === s.branchId)
  const [rows, setRows] = useState<Row[]>([])
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [err, setErr] = useState<unknown>(null)
  const [q, setQ] = useState('')
  const [active, setActive] = useState<SectionKey>('products')
  const refs = useRef<Partial<Record<SectionKey, HTMLElement | null>>>({})
  const can = s.can('platform.settings.update')

  const load = async () => {
    const [sys, br] = await Promise.all([
      api.get<{ items: SettingDto[] }>('/api/v1/platform/settings', { scope: 'SYSTEM' }),
      s.branchId
        ? api.get<{ items: SettingDto[] }>('/api/v1/platform/settings', {
            scope: 'BRANCH',
            branchId: s.branchId,
          })
        : Promise.resolve({ items: [] as SettingDto[] }),
    ])
    const all: Row[] = [
      ...sys.items.map((i) => ({ key: i.key as SettingKey, scope: 'SYSTEM' as const, value: i.value })),
      ...br.items.map((i) => ({ key: i.key as SettingKey, scope: 'BRANCH' as const, value: i.value })),
    ].filter((r) => r.key in META)
    setRows(all)
    setDraft(Object.fromEntries(all.map((r) => [r.key, r.value])))
  }
  useEffect(() => {
    void load().catch(setErr)
  }, [s.branchId])

  const needle = boDau(q.trim())
  const shown = useMemo(() => {
    const m = new Map<SectionKey, Row[]>()
    for (const key of ORDER) {
      const r = rows.find((x) => x.key === key)
      if (!r) continue
      const meta = META[key]
      const sec = SECTIONS.find((x) => x.key === meta.section)!
      if (needle && !boDau(`${sec.label} ${meta.label} ${meta.hint ?? ''}`).includes(needle)) continue
      m.set(meta.section, [...(m.get(meta.section) ?? []), r])
    }
    return m
  }, [rows, needle])
  const changed = rows.filter((r) => JSON.stringify(draft[r.key]) !== JSON.stringify(r.value))

  const save = async () => {
    setErr(null)
    try {
      await api.put(
        '/api/v1/platform/settings',
        changed.map((r) => ({
          scope: r.scope,
          branchId: r.scope === 'BRANCH' ? s.branchId : undefined,
          key: r.key,
          value: draft[r.key],
        })),
      )
      toast.success(`Đã lưu ${changed.length} thiết lập`)
      clearBranchSettingCache()
      await load()
    } catch (e) {
      setErr(e)
    }
  }

  const control = (r: Row) => {
    const key = r.key
    const meta = META[key]
    const kind = SETTING_DEFS[key].kind
    const v = draft[key]
    const set = (x: unknown) => setDraft({ ...draft, [key]: x })
    if (kind.type === 'boolean')
      return <Switch label={meta.label} checked={v === true} disabled={!can} onChange={set} />
    if (kind.type === 'enum')
      return (
        <SelectField
          aria-label={meta.label}
          value={String(v)}
          disabled={!can}
          onChange={set}
          options={kind.values.map((o) => ({ value: o, label: meta.options?.[o] ?? o }))}
        />
      )
    if (kind.type === 'set') {
      const cur = Array.isArray(v) ? (v as string[]) : []
      return (
        <div className="w-set__set">
          {kind.values.map((o) => (
            <Checkbox
              key={o}
              label={meta.options?.[o] ?? o}
              checked={cur.includes(o)}
              disabled={!can}
              onChange={(on) =>
                set(on ? kind.values.filter((x) => x === o || cur.includes(x)) : cur.filter((x) => x !== o))
              }
            />
          ))}
        </div>
      )
    }
    return (
      <TextField
        aria-label={meta.label}
        value={String(v ?? '')}
        inputMode="numeric"
        disabled={!can}
        onChange={(x) => /^\d*$/.test(x) && set(x === '' ? 0 : Number.parseInt(x, 10))}
      />
    )
  }

  return (
    <div className="k-page w-set">
      <PageHeader
        title="Thiết lập cửa hàng"
        actions={
          can && (
            <Button variant="primary" disabled={!changed.length} onClick={() => void save()}>
              Lưu{changed.length ? ` (${changed.length})` : ''}
            </Button>
          )
        }
      />
      <ErrorBanner error={err} />
      <div className="w-set__layout">
        <nav className="w-set__nav" aria-label="Mục thiết lập">
          <input
            className="k-input"
            placeholder="Tìm kiếm thiết lập"
            aria-label="Tìm kiếm thiết lập"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {SECTIONS.filter((x) => shown.has(x.key)).map((x) => (
            <button
              key={x.key}
              type="button"
              className={`w-set__nav-item${active === x.key ? ' is-active' : ''}`}
              onClick={() => {
                setActive(x.key)
                refs.current[x.key]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              {x.label}
            </button>
          ))}
        </nav>
        <div className="w-set__body">
          {!shown.size && <p className="k-muted">Không có thiết lập nào khớp “{q}”.</p>}
          {SECTIONS.filter((x) => shown.has(x.key)).map((sec) => (
            <section
              key={sec.key}
              className="w-set__section"
              ref={(el) => {
                refs.current[sec.key] = el
              }}
              data-testid={`settings-${sec.key}`}
            >
              <h2>{sec.label}</h2>
              {shown.get(sec.key)!.map((r) => {
                const meta = META[r.key]
                return (
                  <div key={r.key} className="w-set__row" data-testid={`setting-${r.key}`}>
                    <div className="w-set__text">
                      <div className="w-set__label">
                        {meta.label}
                        {r.scope === 'BRANCH' && (
                          <span className="w-set__tag">
                            Áp dụng cho {branch?.name ?? 'chi nhánh đang làm'}
                          </span>
                        )}
                      </div>
                      {meta.hint && <div className="w-set__hint">{meta.hint}</div>}
                    </div>
                    <div className="w-set__control">{control(r)}</div>
                  </div>
                )
              })}
              {!needle &&
                sec.links
                  ?.filter((l) => !l.perm || s.can(l.perm))
                  .map((l) => (
                    <div key={l.to} className="w-set__row">
                      <div className="w-set__label">{l.label}</div>
                      <Link className="w-set__link" to={l.to}>
                        Mở →
                      </Link>
                    </div>
                  ))}
            </section>
          ))}
          <p className="k-muted w-set__note">
            Quy tắc đã chốt không chỉnh ở đây: giá vốn bình quân theo chi nhánh, khách lẻ không ghi nợ, khách
            / nhà cung cấp riêng từng chi nhánh.
          </p>
        </div>
      </div>
    </div>
  )
}
