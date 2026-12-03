/**
 * Kết nối hóa đơn điện tử (CR-037): nhà cung cấp, MST người bán, mẫu số / ký hiệu, chi nhánh dùng, tự phát hành khi bán.
 * Mật khẩu / khóa kết nối không bao giờ hiện lại (ô trống khi sửa = giữ nguyên).
 */
import { useCallback, useEffect, useState } from 'react'
import {
  Badge,
  Button,
  Checkbox,
  type Column,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  SelectField,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import type { EInvoiceAccount, ProviderInfo } from './types'
import './accounting.css'

interface Form {
  id?: string
  name: string
  provider: string
  taxCode: string
  templateCode: string
  series: string
  autoIssue: boolean
  status: 'ACTIVE' | 'INACTIVE'
  allBranches: boolean
  branchIds: string[]
  config: Record<string, string>
}
const blank = (provider = 'SANDBOX'): Form => ({
  name: '',
  provider,
  taxCode: '',
  templateCode: '1',
  series: '',
  autoIssue: false,
  status: 'ACTIVE',
  allBranches: true,
  branchIds: [],
  config: {},
})

export function EInvoiceAccountsPage() {
  const { can, me } = useSession()
  const toast = useToast()
  const [items, setItems] = useState<EInvoiceAccount[]>([])
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const branches = me?.branches ?? []
  const load = useCallback(async () => {
    try {
      const [a, p] = await Promise.all([
        api.get<{ items: EInvoiceAccount[] }>('/api/v1/accounting/einvoice/accounts'),
        api.get<{ items: ProviderInfo[] }>('/api/v1/accounting/einvoice/providers'),
      ])
      setItems(a.items)
      setProviders(p.items)
    } catch (e) {
      setErr(e)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  const canEdit = can('accounting.einvoice.config')
  const prov = providers.find((p) => p.code === form?.provider)

  const save = async () => {
    if (!form) return
    setBusy(true)
    setErr(null)
    const body = {
      name: form.name,
      provider: form.provider,
      taxCode: form.taxCode,
      templateCode: form.templateCode || null,
      series: form.series,
      autoIssue: form.autoIssue,
      status: prov && !prov.available ? 'INACTIVE' : form.status,
      branchIds: form.allBranches ? null : form.branchIds,
      config: form.config,
    }
    try {
      if (form.id) await api.put(`/api/v1/accounting/einvoice/accounts/${form.id}`, body)
      else await api.post('/api/v1/accounting/einvoice/accounts', body)
      toast.success('Đã lưu kết nối hóa đơn điện tử')
      setForm(null)
      await load()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }

  const cols: Column<EInvoiceAccount>[] = [
    { key: 'name', title: 'Tên kết nối', render: (x) => <b>{x.name}</b> },
    { key: 'providerName', title: 'Nhà cung cấp' },
    { key: 'taxCode', title: 'MST người bán', width: 140 },
    {
      key: 'series',
      title: 'Mẫu số – Ký hiệu',
      width: 150,
      render: (x) => [x.templateCode, x.series].filter(Boolean).join(' – '),
    },
    {
      key: 'branchIds',
      title: 'Chi nhánh',
      render: (x) =>
        x.branchIds
          ? x.branchIds.map((id) => branches.find((b) => b.id === id)?.name ?? '…').join(', ')
          : 'Tất cả chi nhánh',
    },
    { key: 'autoIssue', title: 'Tự phát hành', width: 120, render: (x) => (x.autoIssue ? 'Có' : 'Không') },
    {
      key: 'status',
      title: 'Trạng thái',
      width: 130,
      render: (x) => (
        <Badge tone={x.status === 'ACTIVE' ? 'success' : undefined}>
          {x.status === 'ACTIVE' ? 'Đang dùng' : 'Ngừng dùng'}
        </Badge>
      ),
    },
  ]

  return (
    <div className="k-page">
      <PageHeader
        title="Kết nối hóa đơn điện tử"
        actions={
          canEdit ? (
            <Button variant="primary" onClick={() => setForm(blank())}>
              + Thêm kết nối
            </Button>
          ) : undefined
        }
      />
      <ErrorBanner error={form ? null : err} />
      <DataTable
        id="einvoice-accounts"
        rows={items}
        rowKey={(x) => x.id}
        columns={cols}
        onRowClick={
          canEdit
            ? (x) =>
                setForm({
                  id: x.id,
                  name: x.name,
                  provider: x.provider,
                  taxCode: x.taxCode,
                  templateCode: x.templateCode ?? '',
                  series: x.series,
                  autoIssue: x.autoIssue,
                  status: x.status,
                  allBranches: !x.branchIds,
                  branchIds: x.branchIds ?? [],
                  config: {},
                })
            : undefined
        }
        empty="Chưa có kết nối — thêm kết nối thử nghiệm để chạy thử quy trình phát hành"
      />
      <ul className="k-acc-notes">
        <li>
          Ký hiệu hóa đơn theo Thông tư 78/2021: ví dụ <b>1C26TAA</b> (1 = hóa đơn GTGT, 2 = hóa đơn bán hàng;
          C = có mã của cơ quan thuế; 26 = năm 2026; T = đăng ký với cơ quan thuế).
        </li>
        <li>
          Nhà cung cấp thật (Viettel, VNPT, MISA, BKAV…) sẽ được nối khi có tài khoản và tài liệu kết nối;
          hiện lưu được thông tin ở trạng thái ngừng dùng.
        </li>
        <li>"Tự phát hành" cần việc nền đang chạy: hóa đơn bán hoàn thành sẽ được phát hành ngay sau đó.</li>
      </ul>
      {form && (
        <Modal
          open
          wide
          title={form.id ? 'Sửa kết nối hóa đơn điện tử' : 'Thêm kết nối hóa đơn điện tử'}
          onClose={() => setForm(null)}
          footer={
            <>
              <Button onClick={() => setForm(null)}>Bỏ qua</Button>
              <Button variant="primary" disabled={busy} onClick={() => void save()}>
                Lưu
              </Button>
            </>
          }
        >
          <ErrorBanner error={err} />
          <div className="k-grid-2">
            <SelectField
              label="Nhà cung cấp"
              value={form.provider}
              onChange={(v) => setForm({ ...form, provider: v })}
              options={providers.map((p) => ({
                value: p.code,
                label: p.available ? p.name : `${p.name} (chưa tích hợp)`,
              }))}
            />
            <TextField
              label="Tên kết nối"
              value={form.name}
              onChange={(v) => setForm({ ...form, name: v })}
              placeholder="Vd: HĐĐT chi nhánh trung tâm"
            />
            <TextField
              label="Mã số thuế người bán"
              value={form.taxCode}
              inputMode="numeric"
              onChange={(v) => setForm({ ...form, taxCode: v })}
            />
            <div className="k-grid-2">
              <TextField
                label="Mẫu số"
                value={form.templateCode}
                onChange={(v) => setForm({ ...form, templateCode: v })}
              />
              <TextField
                label="Ký hiệu"
                value={form.series}
                placeholder="1C26TAA"
                onChange={(v) => setForm({ ...form, series: v.toUpperCase() })}
              />
            </div>
            {prov?.fields.map((f) => (
              <TextField
                key={f.key}
                label={f.label}
                type={f.secret ? 'password' : 'text'}
                autoComplete="off"
                placeholder={form.id ? 'Để trống = giữ nguyên' : undefined}
                value={form.config[f.key] ?? ''}
                onChange={(v) => setForm({ ...form, config: { ...form.config, [f.key]: v } })}
              />
            ))}
          </div>
          {prov && <p className="k-muted">{prov.note}</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            <Checkbox
              label="Dùng cho tất cả chi nhánh"
              checked={form.allBranches}
              onChange={(v) => setForm({ ...form, allBranches: v })}
            />
            {!form.allBranches && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, paddingLeft: 24 }}>
                {branches.map((b) => (
                  <Checkbox
                    key={b.id}
                    label={b.name}
                    checked={form.branchIds.includes(b.id)}
                    onChange={(v) =>
                      setForm({
                        ...form,
                        branchIds: v ? [...form.branchIds, b.id] : form.branchIds.filter((x) => x !== b.id),
                      })
                    }
                  />
                ))}
              </div>
            )}
            <Checkbox
              label="Tự phát hành hóa đơn điện tử khi hoàn thành hóa đơn bán"
              checked={form.autoIssue}
              onChange={(v) => setForm({ ...form, autoIssue: v })}
            />
            <Checkbox
              label="Đang dùng"
              disabled={!!prov && !prov.available}
              checked={form.status === 'ACTIVE' && !!prov?.available}
              onChange={(v) => setForm({ ...form, status: v ? 'ACTIVE' : 'INACTIVE' })}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}
