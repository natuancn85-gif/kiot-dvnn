/**
 * KV-006 (đối chiếu KiotViet): thêm hàng mới ngay trên màn hình bán — gõ tên không thấy → "+ Thêm mới hàng hóa".
 * Tên, nhóm, ĐVT, giá bán, mã vạch; **giá vốn + tồn kho** (như KiotViet) khi có quyền kiểm kho + xem giá vốn → lập phiếu
 * kiểm kho đầu kỳ cho hàng mới ở kho đang bán (S14 — giá vốn nhập tay).
 */
import { useEffect, useState } from 'react'
import { toD } from '@kiot/domain-core'
import { Button, ErrorBanner, Modal, PriceInput, QtyInput, errorText, useToast } from '@kiot/ui'
import { api } from './api'
import type { Catalog } from './catalog'

export function NewProductDialog({
  open,
  name: initial,
  catalog,
  warehouseId,
  canOpening,
  onClose,
  onCreated,
}: {
  open: boolean
  name: string
  catalog: Catalog
  /** Kho đang bán — nơi ghi tồn đầu. */
  warehouseId: string
  /** Có quyền lập + hoàn thành kiểm kho và xem giá vốn → hiện ô Giá vốn / Tồn kho. */
  canOpening: boolean
  onClose: () => void
  onCreated: (productId: string) => void | Promise<void>
}) {
  const looksLikeCode = /^\d{6,}$/.test(initial)
  const [name, setName] = useState('')
  const [barcode, setBarcode] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [unitName, setUnitName] = useState('')
  const [price, setPrice] = useState('')
  const [cost, setCost] = useState('')
  const [qty, setQty] = useState('')
  const toast = useToast()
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
    setCost('')
    setQty('')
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
      if (canOpening && toD(qty || '0').gt(0)) {
        try {
          await api.command(
            '/api/v1/inventory/stocktakes',
            {
              action: 'complete',
              warehouseId,
              isOpening: true,
              note: 'Tồn đầu khi thêm hàng tại quầy',
              lines: [{ productId: r.id, actualQty: qty, openingUnitCost: cost || '0' }],
            },
            crypto.randomUUID(),
          )
        } catch (e) {
          toast.error(`Đã tạo hàng nhưng chưa ghi được tồn đầu: ${errorText(e)}`)
        }
      }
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
      {canOpening && (
        <>
          <div className="k-field">
            <label>Giá vốn</label>
            <PriceInput aria-label="Giá vốn" value={cost} onChange={setCost} />
          </div>
          <div className="k-field">
            <label>Tồn kho</label>
            <QtyInput aria-label="Tồn kho" value={qty} onChange={setQty} />
          </div>
        </>
      )}
      <p className="k-muted p-small">
        Mã hàng tự sinh.{canOpening ? ' Tồn kho ghi vào kho đang bán bằng phiếu kiểm kho đầu kỳ.' : ''}
      </p>
    </Modal>
  )
}
