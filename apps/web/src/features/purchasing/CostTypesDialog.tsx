/** Thiết lập chi phí nhập hàng (05 C4c): trả NCC / bên khác, VNĐ hoặc %, tự thêm vào phiếu nhập, ngừng / xóa (khi chưa dùng). */
import { useEffect, useState } from 'react'
import type { PurchaseCostTypeDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  Checkbox,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
  PercentInput,
  SelectField,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'

export function CostTypesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast()
  const [items, setItems] = useState<PurchaseCostTypeDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [f, setF] = useState({
    name: '',
    kind: 'SUPPLIER',
    mode: 'VND',
    value: '',
    autoApply: false,
    refundable: true,
  })
  const load = () =>
    api
      .get<{ items: PurchaseCostTypeDto[] }>('/api/v1/purchasing/cost-types', { all: 'true' })
      .then((r) => setItems(r.items))
      .catch(setErr)
  useEffect(() => {
    if (open) {
      setErr(null)
      void load()
    }
  }, [open])
  if (!open) return null
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setErr(null)
    try {
      await fn()
      toast.success(msg)
      await load()
      return true
    } catch (e) {
      setErr(e)
      return false
    }
  }
  return (
    <Modal open wide title="Chi phí nhập hàng" onClose={onClose}>
      <ErrorBanner error={err} />
      <table className="k-table">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Tên</th>
            <th>Loại</th>
            <th className="k-num">Giá trị</th>
            <th>Tự thêm</th>
            <th>Trạng thái</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id}>
              <td>{c.code}</td>
              <td>{c.name}</td>
              <td>{c.kind === 'SUPPLIER' ? 'Trả NCC' : 'Trả bên khác'}</td>
              <td className="k-num">{c.valueRatio !== null ? `${c.valueRatio}%` : formatMoney(c.value)}</td>
              <td>{c.autoApply ? 'Có' : ''}</td>
              <td>
                {c.status === 'ACTIVE' ? <Badge tone="success">Đang dùng</Badge> : <Badge>Ngừng</Badge>}
              </td>
              <td style={{ display: 'flex', gap: 4 }}>
                <Button
                  size="sm"
                  onClick={() =>
                    void run(
                      () =>
                        api.put(`/api/v1/purchasing/cost-types/${c.id}`, {
                          name: c.name,
                          kind: c.kind,
                          value: c.value,
                          valueRatio: c.valueRatio,
                          status: c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                        }),
                      'Đã cập nhật',
                    )
                  }
                >
                  {c.status === 'ACTIVE' ? 'Ngừng' : 'Dùng lại'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => void run(() => api.del(`/api/v1/purchasing/cost-types/${c.id}`), 'Đã xóa')}
                >
                  Xóa
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Thêm chi phí</h4>
      <div
        style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: '0 12px', alignItems: 'end' }}
      >
        <TextField label="Tên chi phí" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
        <SelectField
          label="Trả cho"
          value={f.kind}
          onChange={(v) => setF({ ...f, kind: v })}
          options={[
            { value: 'SUPPLIER', label: 'Nhà cung cấp' },
            { value: 'OTHER', label: 'Bên khác' },
          ]}
        />
        <SelectField
          label="Tính theo"
          value={f.mode}
          onChange={(v) => setF({ ...f, mode: v, value: '' })}
          options={[
            { value: 'VND', label: 'VNĐ' },
            { value: 'PCT', label: '% tiền hàng' },
          ]}
        />
        <Field label="Giá trị">
          {f.mode === 'PCT' ? (
            <PercentInput aria-label="Giá trị %" value={f.value} onChange={(v) => setF({ ...f, value: v })} />
          ) : (
            <MoneyInput aria-label="Giá trị" value={f.value} onChange={(v) => setF({ ...f, value: v })} />
          )}
        </Field>
      </div>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        <Checkbox
          label="Tự thêm vào phiếu nhập"
          checked={f.autoApply}
          onChange={(v) => setF({ ...f, autoApply: v })}
        />
        <Checkbox
          label="Hoàn lại khi trả hàng nhập"
          checked={f.refundable}
          onChange={(v) => setF({ ...f, refundable: v })}
        />
        <Button
          variant="primary"
          disabled={!f.name.trim() || !f.value}
          onClick={async () => {
            const ok = await run(
              () =>
                api.post('/api/v1/purchasing/cost-types', {
                  name: f.name.trim(),
                  kind: f.kind,
                  ...(f.mode === 'PCT' ? { valueRatio: f.value } : { value: f.value }),
                  autoApply: f.autoApply,
                  refundable: f.refundable,
                }),
              'Đã thêm chi phí',
            )
            if (ok) setF({ ...f, name: '', value: '' })
          }}
        >
          Thêm
        </Button>
      </div>
    </Modal>
  )
}
