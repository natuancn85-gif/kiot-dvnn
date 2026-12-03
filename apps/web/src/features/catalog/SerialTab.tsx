import { useEffect, useState } from 'react'
import type { WarehouseDto } from '@kiot/api-client'
import { Button, ErrorBanner, SelectField, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

interface SerialRow {
  serial: string
  status: string
  warehouseId: string | null
  warehouseName: string | null
  branchId: string | null
  lastDocType: string | null
  lastDocCode: string | null
  updatedAt: string
}

export const SERIAL_STATUS: Record<string, string> = {
  IN_STOCK: 'Trong kho',
  IN_TRANSIT: 'Đang chuyển',
  SOLD: 'Đã bán',
  RETURNED_TO_SUPPLIER: 'Đã trả NCC',
  DISPOSED: 'Đã xuất hủy',
  LOST: 'Mất',
}

/**
 * CR-035: tab Serial/IMEI ở chi tiết hàng — danh sách serial (lọc trạng thái, tìm), khai báo serial cho hàng đang tồn
 * (hàng nhập trước khi bật quản lý serial, hàng chuyển từ KiotViet).
 */
export function SerialTab({ productId, onChanged }: { productId: string; onChanged?: () => void }) {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<SerialRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [whs, setWhs] = useState<WarehouseDto[]>([])
  const [wh, setWh] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const canDeclare = s.can('catalog.product.update')
  const load = () =>
    api
      .get<{ items: SerialRow[]; counts: Record<string, number> }>('/api/v1/inventory/serials', {
        productId,
        status: status || undefined,
        q: q.trim() || undefined,
      })
      .then((r) => {
        setRows(r.items)
        setCounts(r.counts)
      })
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [productId, status, q])
  useEffect(() => {
    if (!canDeclare) return
    void api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => {
        const mine = r.items.filter((w) => w.branchId === s.branchId)
        setWhs(mine)
        setWh((cur) => cur || (mine.find((w) => w.isDefault) ?? mine[0])?.id || '')
      })
      .catch(() => setWhs([]))
  }, [s.branchId, canDeclare])
  const list = text
    .split(/[\n,;]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  const declare = async () => {
    setBusy(true)
    setErr(null)
    try {
      await api.post('/api/v1/inventory/serials/declare', { warehouseId: wh, productId, serials: list })
      toast.success(`Đã khai báo ${list.length} Serial/IMEI`)
      setText('')
      await load()
      onChanged?.()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div data-testid="serial-tab">
      <ErrorBanner error={err} />
      <div className="k-muted" style={{ marginBottom: 6 }}>
        {Object.entries(SERIAL_STATUS)
          .filter(([k]) => counts[k])
          .map(([k, v]) => `${v}: ${counts[k]}`)
          .join(' · ') || 'Chưa có Serial/IMEI nào'}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <SelectField
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'Tất cả' },
            ...Object.entries(SERIAL_STATUS).map(([value, label]) => ({ value, label })),
          ]}
        />
        <TextField label="Tìm serial" value={q} onChange={setQ} />
      </div>
      <table className="k-table" aria-label="Danh sách Serial/IMEI">
        <thead>
          <tr>
            <th>Serial/IMEI</th>
            <th>Trạng thái</th>
            <th>Kho</th>
            <th>Chứng từ gần nhất</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.serial}>
              <td>{r.serial}</td>
              <td>{SERIAL_STATUS[r.status] ?? r.status}</td>
              <td>{r.warehouseName ?? ''}</td>
              <td>{r.lastDocCode ?? (r.lastDocType === 'KBS' ? 'Khai báo' : '')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {canDeclare && whs.length > 0 && (
        <fieldset className="k-fieldset" style={{ marginTop: 10 }}>
          <legend>Khai báo Serial/IMEI cho hàng đang tồn</legend>
          <p className="k-muted">
            Dùng cho hàng đã có trong kho trước khi bật quản lý Serial/IMEI. Số serial khai báo không vượt quá
            số tồn chưa có serial.
          </p>
          <SelectField
            label="Kho"
            value={wh}
            onChange={setWh}
            options={whs.map((w) => ({ value: w.id, label: w.name }))}
          />
          <label className="k-field">
            <span>Serial/IMEI (mỗi dòng 1 số, hoặc cách nhau dấu phẩy)</span>
            <textarea
              className="k-input"
              rows={4}
              aria-label="Serial/IMEI khai báo"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div style={{ textAlign: 'right' }}>
            <Button variant="primary" disabled={busy || !wh || !list.length} onClick={() => void declare()}>
              Khai báo ({list.length})
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
