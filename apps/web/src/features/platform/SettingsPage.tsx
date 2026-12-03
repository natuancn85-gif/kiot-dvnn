import { useEffect, useState } from 'react'
import type { SettingDto } from '@kiot/api-client'
import { SETTING_DEFS, type SettingKey } from '@kiot/contracts'
import { Button, Checkbox, ErrorBanner, PageHeader, SelectField, Tabs, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { clearBranchSettingCache } from '../../lib/use-branch-setting'

/** Nhãn tiếng Việt + nhóm (01 A3). */
const LABELS: Record<SettingKey, { group: string; label: string; options?: Record<string, string> }> = {
  code_rule: {
    group: 'Chứng từ',
    label: 'Quy tắc mã chứng từ',
    options: {
      SEQUENTIAL: 'Tuần tự (HD000123)',
      TIME: 'Theo thời gian (HD261129000123)',
      RANDOM: 'Ngẫu nhiên',
    },
  },
  return_days: { group: 'Đơn hàng', label: 'Số ngày cho phép trả hàng' },
  return_overdue_rule: {
    group: 'Đơn hàng',
    label: 'Trả hàng quá hạn',
    options: { WARN: 'Cảnh báo', BLOCK: 'Chặn' },
  },
  allow_sell_reserved: { group: 'Đơn hàng', label: 'Cho phép bán / chuyển hàng khách đã đặt' },
  print_quote: { group: 'Đơn hàng', label: 'In báo giá từ màn hình bán hàng' },
  confirm_before_pay: { group: 'Đơn hàng', label: 'Hộp xác nhận trước khi hoàn tất bán' },
  surcharge_enabled: { group: 'Đơn hàng', label: 'Thu khác (phí dịch vụ, phí giao hàng…)' },
  cash_rounding: {
    group: 'Đơn hàng',
    label: 'Làm tròn tiền mặt trên màn hình bán hàng',
    options: { NONE: 'Không làm tròn', HUNDRED: 'Tròn trăm', THOUSAND: 'Tròn nghìn' },
  },
  debt_limit_mode: {
    group: 'Khách hàng',
    label: 'Vượt hạn mức nợ',
    options: { WARN: 'Cảnh báo', BLOCK: 'Chặn' },
  },
  max_discount_ratio: { group: 'Bán hàng', label: 'Giảm giá tối đa (%) khi không có quyền vượt giới hạn' },
  block_cash_overdraft: { group: 'Sổ quỹ', label: 'Chặn chi vượt tồn quỹ tiền mặt' },
  vat_enabled: { group: 'Thuế', label: 'Bật thuế VAT' },
  vat_entity_type: {
    group: 'Thuế',
    label: 'Loại hình',
    options: { ENTERPRISE: 'Doanh nghiệp', HOUSEHOLD: 'Hộ kinh doanh' },
  },
  vat_method: {
    group: 'Thuế',
    label: 'Phương pháp tính thuế',
    options: { DEDUCTION: 'Khấu trừ', DIRECT: 'Trực tiếp' },
  },
  vat_default_rate: { group: 'Thuế', label: 'Thuế suất mặc định (%)' },
  price_includes_vat: { group: 'Thuế', label: 'Giá bán đã gồm thuế' },
  lot_tracking_enabled: { group: 'Hàng hóa', label: 'Quản lý Lô – Hạn sử dụng (GĐ2)' },
  serial_tracking_enabled: { group: 'Hàng hóa', label: 'Quản lý Serial/IMEI ở chi nhánh này' },
  allow_negative_stock: { group: 'Hàng hóa', label: 'Cho phép giao dịch khi hết tồn kho' },
  purchase_cost_enabled: { group: 'Mua hàng', label: 'Chi phí nhập hàng' },
  shift_required: { group: 'Kết ca', label: 'Bật kết ca ở chi nhánh này' },
  shift_open_time_editable: { group: 'Kết ca', label: 'Cho sửa giờ mở ca' },
  product_group_scope_enabled: { group: 'Hàng hóa', label: 'Phân quyền theo nhóm hàng' },
  owner_manager_mode: { group: 'Khách hàng', label: 'Quản lý theo người phụ trách' },
  transfer_overdue_days: { group: 'Kho', label: 'Số ngày chuyển hàng quá hạn nhận' },
  shift_diff_threshold: { group: 'Kết ca', label: 'Ngưỡng chênh lệch tiền khi kết ca (đồng)' },
  period_lock_monthly: { group: 'Dữ liệu', label: 'Nhắc khóa sổ hàng tháng' },
  loyalty_enabled: { group: 'Tích điểm', label: 'Bật tích điểm cho khách hàng' },
  loyalty_earn_amount: { group: 'Tích điểm', label: 'Số tiền (đồng) để được 1 điểm' },
  loyalty_redeem_enabled: { group: 'Tích điểm', label: 'Cho thanh toán bằng điểm' },
  loyalty_point_value: { group: 'Tích điểm', label: 'Giá trị 1 điểm khi thanh toán (đồng)' },
  loyalty_redeem_min_points: { group: 'Tích điểm', label: 'Số điểm tối thiểu để đổi' },
}

function SettingsForm({ scope, branchId }: { scope: 'SYSTEM' | 'BRANCH'; branchId?: string }) {
  const s = useSession()
  const toast = useToast()
  const [items, setItems] = useState<SettingDto[]>([])
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [err, setErr] = useState<unknown>(null)
  const load = () =>
    api.get<{ items: SettingDto[] }>('/api/v1/platform/settings', { scope, branchId }).then((r) => {
      setItems(r.items)
      setDraft(Object.fromEntries(r.items.map((i) => [i.key, i.value])))
    })
  useEffect(() => {
    void load().catch(setErr)
  }, [scope, branchId])
  const can = s.can('platform.settings.update')
  const groups = [...new Set(items.map((i) => LABELS[i.key as SettingKey]?.group ?? 'Khác'))]
  const changed = items.filter((i) => JSON.stringify(draft[i.key]) !== JSON.stringify(i.value))
  return (
    <div>
      <ErrorBanner error={err} />
      {groups.map((g) => (
        <div key={g} className="k-card" style={{ marginBottom: 10 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>{g}</div>
          {items
            .filter((i) => (LABELS[i.key as SettingKey]?.group ?? 'Khác') === g)
            .map((i) => {
              const key = i.key as SettingKey
              const meta = LABELS[key]
              const kind = SETTING_DEFS[key].kind
              const v = draft[key]
              if (kind.type === 'boolean')
                return (
                  <div key={key} style={{ marginBottom: 8 }}>
                    <Checkbox
                      label={meta.label}
                      checked={v === true}
                      disabled={!can}
                      onChange={(x) => setDraft({ ...draft, [key]: x })}
                    />
                  </div>
                )
              if (kind.type === 'enum')
                return (
                  <SelectField
                    key={key}
                    label={meta.label}
                    value={String(v)}
                    disabled={!can}
                    onChange={(x) => setDraft({ ...draft, [key]: x })}
                    options={kind.values.map((o) => ({ value: o, label: meta.options?.[o] ?? o }))}
                  />
                )
              return (
                <TextField
                  key={key}
                  label={meta.label}
                  value={String(v ?? '')}
                  inputMode="numeric"
                  disabled={!can}
                  onChange={(x) =>
                    /^\d*$/.test(x) && setDraft({ ...draft, [key]: x === '' ? 0 : Number.parseInt(x, 10) })
                  }
                />
              )
            })}
        </div>
      ))}
      {can && (
        <div style={{ textAlign: 'right' }}>
          <Button
            variant="primary"
            disabled={!changed.length}
            onClick={async () => {
              setErr(null)
              try {
                await api.put(
                  '/api/v1/platform/settings',
                  changed.map((i) => ({
                    scope,
                    branchId: scope === 'BRANCH' ? branchId : undefined,
                    key: i.key,
                    value: draft[i.key],
                  })),
                )
                toast.success(`Đã lưu ${changed.length} thiết lập`)
                clearBranchSettingCache()
                await load()
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Lưu ({changed.length})
          </Button>
        </div>
      )}
    </div>
  )
}

export function SettingsPage() {
  const s = useSession()
  const [tab, setTab] = useState<'SYSTEM' | 'BRANCH'>('SYSTEM')
  const branch = s.me?.branches.find((b) => b.id === s.branchId)
  return (
    <div className="k-page">
      <PageHeader title="Thiết lập cửa hàng" />
      <p className="k-muted">
        Các quy tắc đã chốt không có ở đây: giá vốn bình quân theo chi nhánh, chặn bán âm kho khi online,
        khách lẻ không ghi nợ, khách / NCC riêng từng chi nhánh.
      </p>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'SYSTEM', label: 'Toàn chuỗi' },
          { key: 'BRANCH', label: `Chi nhánh ${branch?.name ?? ''}` },
        ]}
      />
      {tab === 'SYSTEM' ? (
        <SettingsForm scope="SYSTEM" />
      ) : (
        <SettingsForm scope="BRANCH" branchId={s.branchId!} />
      )}
    </div>
  )
}
