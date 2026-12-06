/**
 * Phần nhỏ của dòng giỏ hàng trên máy bán (gói G1, đối chiếu KiotViet):
 * - KV-008 `LinePriceBox`: bấm đơn giá → bảng nhỏ Đơn giá · Giảm giá (đ / %) · Giá bán (gõ giá sau giảm, tự suy ra giảm giá).
 * - KV-009 `LineMenu` (⋮): Ghi chú dòng, Xem chi tiết hàng; `ProductDetailDialog`: tồn các kho / chi nhánh, giá.
 * Số tiền chỉ tính bằng `domain-core` (giá trị CHUỖI), không viết phép tính tiền riêng ở đây.
 */
import { useEffect, useRef, useState } from 'react'
import { toD } from '@kiot/domain-core'
import {
  Button,
  Modal,
  MoneyInput,
  PercentInput,
  PriceInput,
  errorText,
  formatMoney,
  formatQty,
} from '@kiot/ui'
import { api } from './api'
import type { CartLineView } from './cart'
import type { Catalog, PosProduct } from './catalog'
import type { DraftLine } from './db'

/** Giá bán 1 đơn vị sau giảm giá dòng (chỉ để hiện; làm tròn đồng). */
export function netUnitPrice(v: CartLineView): string {
  const qty = toD(v.line.qty || '0')
  if (v.line.salePrice) return toD(v.line.salePrice).gt(v.unitPrice) ? v.unitPrice : v.line.salePrice
  if (!qty.gt(0)) return v.unitPrice
  return toD(v.lineAmount).minus(v.lineDiscount).div(qty).toDecimalPlaces(0).toString()
}

/** Ô đơn giá của dòng: hiện giá sau giảm (gạch giá gốc nếu có giảm); bấm mở bảng nhỏ. */
export function LinePriceBox({
  view: v,
  index,
  canEditPrice,
  canDiscount = true,
  onChange,
}: {
  view: CartLineView
  index: number
  canEditPrice: boolean
  /** CR-057: không có quyền giảm giá → không hiện ô giảm giá / giá bán. */
  canDiscount?: boolean
  onChange: (p: Partial<DraftLine>) => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const l = v.line
  const n = index + 1
  const net = netUnitPrice(v)
  const discounted = toD(v.lineDiscount).gt(0)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  return (
    <div className="p-price" ref={box}>
      <button
        type="button"
        className="p-price__btn"
        aria-label={`Sửa giá dòng ${n}`}
        aria-expanded={open}
        title="Bấm để sửa đơn giá / giảm giá / giá bán"
        onClick={() => setOpen((x) => !x)}
      >
        {discounted && <s className="k-muted">{formatMoney(v.unitPrice)}</s>}
        <span>{formatMoney(net)}</span>
      </button>
      {open && (
        <div
          className="p-price__pop"
          role="dialog"
          aria-label={`Giá dòng ${n}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter') {
              e.preventDefault()
              setOpen(false)
            }
          }}
        >
          <label className="p-price__row">
            <span>Đơn giá</span>
            {canEditPrice ? (
              <PriceInput
                aria-label={`Đơn giá dòng ${n}`}
                value={v.unitPrice}
                autoFocus
                onChange={(pr) => onChange({ unitPrice: pr === '' || toD(pr).eq(v.basePrice) ? null : pr })}
              />
            ) : (
              <b>{formatMoney(v.unitPrice)}</b>
            )}
          </label>
          {!canDiscount && <div className="k-muted p-small">Tài khoản này không có quyền giảm giá.</div>}
          <div className="p-price__row" hidden={!canDiscount}>
            <span>Giảm giá</span>
            <span className="p-disc">
              {l.discountIsRatio && !l.salePrice ? (
                <PercentInput
                  aria-label={`Giảm giá % dòng ${n}`}
                  value={l.discount === '0' ? '' : l.discount}
                  autoFocus={!canEditPrice}
                  onChange={(x) => onChange({ discount: x || '0', salePrice: undefined })}
                />
              ) : (
                <MoneyInput
                  aria-label={`Giảm giá dòng ${n}`}
                  value={
                    l.salePrice
                      ? toD(v.lineDiscount).isZero()
                        ? ''
                        : v.lineDiscount
                      : l.discount === '0'
                        ? ''
                        : l.discount
                  }
                  autoFocus={!canEditPrice}
                  onChange={(x) => onChange({ discount: x || '0', salePrice: undefined })}
                />
              )}
              <button
                type="button"
                className="p-unit"
                title="Đổi VNĐ / %"
                aria-label={`Đổi kiểu giảm giá dòng ${n}`}
                onClick={() =>
                  onChange({ discountIsRatio: !l.discountIsRatio, discount: '0', salePrice: undefined })
                }
              >
                {l.discountIsRatio && !l.salePrice ? '%' : 'đ'}
              </button>
            </span>
          </div>
          <label className="p-price__row" hidden={!canDiscount}>
            <span>Giá bán</span>
            <PriceInput
              aria-label={`Giá bán dòng ${n}`}
              value={net}
              onChange={(x) => {
                if (x === '') return onChange({ salePrice: undefined, discount: '0' })
                // Giá bán cao hơn đơn giá = sửa đơn giá (cần quyền sửa giá — giỏ hàng tự báo nếu không có).
                if (toD(x).gt(v.unitPrice))
                  return onChange({
                    unitPrice: toD(x).eq(v.basePrice) ? null : x,
                    salePrice: undefined,
                    discount: '0',
                  })
                onChange({ salePrice: x, discount: '0', discountIsRatio: false })
              }}
            />
          </label>
          {canDiscount && (
            <div className="k-muted p-small">Giảm giá tính cho cả dòng. Enter / Esc để đóng.</div>
          )}
        </div>
      )}
    </div>
  )
}

/** Menu ⋮ của dòng (KV-009). */
export function LineMenu({
  index,
  onNote,
  onDetail,
}: {
  index: number
  onNote: () => void
  onDetail: () => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  return (
    <div className="p-menu" ref={box}>
      <button
        type="button"
        className="p-del"
        aria-label={`Thêm thao tác dòng ${index + 1}`}
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        ⋮
      </button>
      {open && (
        <div className="p-menu__list" role="menu">
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onNote()
            }}
          >
            Ghi chú
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onDetail()
            }}
          >
            Xem chi tiết
          </button>
        </div>
      )}
    </div>
  )
}

interface StockRow {
  branchName?: string
  warehouseName?: string
  onHand: string
}

/** Chi tiết hàng (KV-009): mã, mã vạch, đơn vị, giá; tồn các chi nhánh khi có mạng + quyền, không thì tồn đệm trên máy. */
export function ProductDetailDialog({
  product: p,
  catalog,
  price,
  online,
  showStock = true,
  onClose,
}: {
  product: PosProduct | null
  catalog: Catalog
  price: string
  online: boolean
  /** CR-050: quyền "Bán hàng · Xem tồn kho". */
  showStock?: boolean
  onClose: () => void
}) {
  const [rows, setRows] = useState<StockRow[] | null>(null)
  const [unit, setUnit] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    setRows(null)
    setErr(null)
    if (!p) return
    const local = () => {
      const base = catalog.products.get(p.baseId)
      setUnit(base?.unitName ?? p.unitName)
      setRows(
        catalog.warehouses.map((w) => ({
          branchName: catalog.branch.name,
          warehouseName: w.name,
          onHand: catalog.onHand(w.id, p.baseId),
        })),
      )
    }
    if (p.type !== 'GOODS') return
    if (!online) return local()
    void api
      .get<{ unitName: string; items: StockRow[] }>(`/api/v1/catalog/products/${p.id}/stock`)
      .then((r) => {
        setUnit(r.unitName)
        setRows(r.items)
      })
      .catch((e: unknown) => {
        // Thu ngân thường không có quyền xem hàng hóa → dùng tồn đệm chi nhánh mình.
        setErr(errorText(e))
        local()
      })
  }, [p, catalog, online])
  return (
    <Modal
      open={!!p}
      title="Chi tiết hàng"
      onClose={onClose}
      footer={<Button onClick={onClose}>Đóng</Button>}
    >
      {p && (
        <div className="p-detail">
          <div className="p-row">
            <span>Mã hàng</span>
            <b>{p.code}</b>
          </div>
          <div className="p-row">
            <span>Tên hàng</span>
            <b>{p.fullName}</b>
          </div>
          <div className="p-row">
            <span>Đơn vị</span>
            <span>
              {catalog
                .unitsOf(p)
                .map((u) =>
                  u.id === p.baseId ? u.unitName : `${u.unitName} = ${formatQty(u.conversionValue)}`,
                )
                .join(' · ') || p.unitName}
            </span>
          </div>
          {p.barcodes.length > 0 && (
            <div className="p-row">
              <span>Mã vạch</span>
              <span>{p.barcodes.join(', ')}</span>
            </div>
          )}
          <div className="p-row">
            <span>Giá bán (bảng giá đang dùng)</span>
            <b>{formatMoney(price)}</b>
          </div>
          {!toD(price).eq(p.basePrice) && (
            <div className="p-row">
              <span>Giá chung</span>
              <span>{formatMoney(p.basePrice)}</span>
            </div>
          )}
          {p.type === 'GOODS' && showStock && (
            <>
              <h4>Tồn kho{unit ? ` (${unit})` : ''}</h4>
              {rows === null ? (
                <div className="k-muted">Đang tải…</div>
              ) : (
                <table className="k-table">
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        <td>{r.branchName}</td>
                        <td>{r.warehouseName}</td>
                        <td className="k-num">{formatQty(r.onHand)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {err && (
                <div className="k-muted p-small">Chỉ hiện tồn chi nhánh này (theo dữ liệu trên máy).</div>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
