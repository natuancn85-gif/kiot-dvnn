/**
 * KV-006 (đối chiếu KiotViet): thêm hàng mới ngay trên màn hình bán — gõ tên không thấy → "+ Thêm mới hàng hóa".
 * Chỉ thông tin cần để bán ngay (tên, nhóm, ĐVT, giá bán, mã vạch); giá vốn / tồn đầu nhập ở trang quản lý (Nhập hàng).
 */
import { useEffect, useState } from 'react'
import { Button, ErrorBanner, Modal, PriceInput } from '@kiot/ui'
import { api } from './api'
import type { Catalog } from './catalog'

export function NewProductDialog({
  open,
  name: initial,
  catalog,
  onClose,
  onCreated,
}: {
  open: boolean
  name: string
  catalog: Catalog
  onClose: () => void
  onCreated: (productId: string) => void | Promise<void>
}) {
  const looksLikeCode = /^\d{6,}$/.test(initial)
  const [name, setName] = useState('')
  const [barcode, setBarcode] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [unitName, setUnitName] = useState('')
  const [price, setPrice] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    // Gõ một dãy số dài (quét mã vạch chưa có) → điền vào mã vạch, còn lại là tên hàng.
    setName(looksLikeCode ? '' : initial)
    setBarcode(looksLikeCode ? initial : '')
    setCategoryId(catalog.categories[0]?.id ?? '')
    setUnitName('')
    setPrice('')
    setErr(null)
  }, [open])
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api.post<{ id: string }>('/api/v1/catalog/products', {
        name: name.trim(),
        categoryId,
        basePrice: price || '0',
        ...(unitName.trim() ? { unitName: unitName.trim() } : {}),
        ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
      })
      await onCreated(r.id)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      title="Thêm hàng hóa"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || !name.trim() || !categoryId}
            onClick={() => void submit()}
          >
            {busy ? 'Đang lưu…' : 'Lưu và thêm vào giỏ'}
          </Button>
        </>
      }
    >
      {err ? <ErrorBanner error={err} /> : null}
      <div className="k-field">
        <label>Tên hàng</label>
        <input
          className="k-input"
          aria-label="Tên hàng"
          autoFocus
          maxLength={250}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="k-field">
        <label>Mã vạch</label>
        <input
          className="k-input"
          aria-label="Mã vạch"
          maxLength={32}
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
        />
      </div>
      <div className="k-field">
        <label>Nhóm hàng</label>
        <select
          className="k-input"
          aria-label="Nhóm hàng mới"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          {catalog.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="k-field">
        <label>Đơn vị tính</label>
        <input
          className="k-input"
          aria-label="Đơn vị tính"
          placeholder="Cái, Gói, Chai…"
          maxLength={30}
          value={unitName}
          onChange={(e) => setUnitName(e.target.value)}
        />
      </div>
      <div className="k-field">
        <label>Giá bán</label>
        <PriceInput aria-label="Giá bán" value={price} onChange={setPrice} />
      </div>
      <p className="k-muted p-small">Mã hàng tự sinh. Giá vốn và tồn đầu nhập ở trang quản lý (Nhập hàng).</p>
    </Modal>
  )
}
