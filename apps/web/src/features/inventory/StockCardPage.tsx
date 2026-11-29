/** Thẻ kho 1 mặt hàng (xem tạm — S09; S14 làm đầy đủ): mọi phát sinh nhập / xuất / hủy theo thời gian, tồn sau mỗi dòng. */
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { Page, ProductDto, ProductLookupDto, StockCardRowDto, WarehouseDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Field,
  PageHeader,
  SearchSuggest,
  formatDateTime,
  formatMoney,
  formatQty,
  rangeToIso,
} from '@kiot/ui'
import { businessDate } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

const DOC_LABEL: Record<string, string> = {
  PN: 'Nhập hàng',
  THN: 'Trả hàng nhập',
  HD: 'Bán hàng',
  TH: 'Khách trả hàng',
  XH: 'Xuất hủy',
  KK: 'Kiểm kho',
  CH: 'Chuyển hàng',
}
const loadProducts = (q: string) =>
  api
    .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
    .then((r) => r.items.filter((p) => p.type === 'GOODS'))

export function StockCardPage() {
  const s = useSession()
  const [params, setParams] = useSearchParams()
  const productId = params.get('productId') ?? ''
  const [product, setProduct] = useState<ProductDto | null>(null)
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [rows, setRows] = useState<StockCardRowDto[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    void api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => setWarehouses(r.items.filter((w) => w.branchId === s.branchId)))
  }, [s.branchId])
  useEffect(() => {
    setProduct(null)
    if (productId)
      void api.get<ProductDto>(`/api/v1/catalog/products/${productId}`).then(setProduct).catch(setErr)
  }, [productId])
  const load = useCallback(
    async (more: boolean) => {
      if (!productId) return setRows([])
      try {
        setErr(null)
        const iso = rangeToIso(range)
        const p = await api.get<Page<StockCardRowDto>>(`/api/v1/catalog/products/${productId}/stock-card`, {
          warehouseId,
          from: iso.from,
          to: iso.to,
          cursor: more ? (cursor ?? undefined) : undefined,
        })
        setRows((r) => (more ? [...r, ...p.items] : p.items))
        setCursor(p.nextCursor)
      } catch (e) {
        setErr(e)
      }
    },
    [productId, warehouseId, range, cursor],
  )
  useEffect(() => {
    void load(false)
  }, [productId, warehouseId, range.from, range.to, s.branchId])
  const showCost = rows[0]?.unitCost !== undefined
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? ''
  return (
    <div className="k-page">
      <PageHeader title={product ? `Thẻ kho — ${product.code} ${product.fullName}` : 'Thẻ kho'} />
      <ErrorBanner error={err} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ width: 360 }}>
          <Field label="Mặt hàng">
            <SearchSuggest<ProductLookupDto>
              ariaLabel="Chọn hàng xem thẻ kho"
              placeholder="Tìm mã, tên, mã vạch"
              load={loadProducts}
              onPick={(p) => setParams({ productId: p.baseProductId })}
              itemKey={(p) => p.id}
              renderItem={(p) => (
                <span>
                  <b>{p.code}</b> {p.fullName}
                </span>
              )}
            />
          </Field>
        </div>
        <Field label="Kho">
          <select
            className="k-select"
            aria-label="Kho"
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
          >
            <option value="">Cả chi nhánh</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </Field>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      {product && (
        <table className="k-table" aria-label="Thẻ kho">
          <thead>
            <tr>
              <th>Thời gian</th>
              <th>Chứng từ</th>
              <th>Loại</th>
              <th>Kho</th>
              <th className="k-num">SL ({product.unitName})</th>
              <th className="k-num">Tồn cuối</th>
              {showCost && <th className="k-num">Giá vốn</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{formatDateTime(r.txnTime)}</td>
                <td>
                  {r.docCode} {r.isReversal && <Badge tone="danger">Hủy</Badge>}
                </td>
                <td>{DOC_LABEL[r.docType] ?? r.docType}</td>
                <td>{whName(r.warehouseId)}</td>
                <td className="k-num">{formatQty(r.qtyChange)}</td>
                <td className="k-num">{formatQty(r.onHandAfter)}</td>
                {showCost && <td className="k-num">{formatMoney(r.unitCost ?? '')}</td>}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="k-muted">
                  Không có phát sinh trong thời gian này
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {cursor && <Button onClick={() => void load(true)}>Xem thêm</Button>}
      {!productId && <p className="k-muted">Chọn 1 mặt hàng để xem thẻ kho.</p>}
    </div>
  )
}
