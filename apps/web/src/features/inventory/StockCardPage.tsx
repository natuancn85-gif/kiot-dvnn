/**
 * Thẻ kho đầy đủ (S14, 03 B3): mọi phát sinh của 1 hàng theo thời gian — lọc kho, thời gian, loại chứng từ, dòng hủy;
 * cột Chứng từ bấm mở chứng từ gốc; dòng "Hủy chứng từ" hiện ở thời điểm hủy, dòng gốc giữ ở thời điểm gốc.
 * Giá vốn / tồn cuối là cột dẫn xuất (có thể đổi khi bộ tính lại giá vốn chạy).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { Page, ProductDto, ProductLookupDto, WarehouseDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  Checkbox,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Field,
  PageHeader,
  SearchSuggest,
  downloadText,
  formatDateTime,
  formatMoney,
  formatQty,
  rangeToIso,
} from '@kiot/ui'
import { businessDate } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { type CardRow, DOC_TYPES } from './types'

const FILTER_TYPES = ['HD', 'TH', 'PN', 'THN', 'KK', 'XH', 'XD', 'CH', 'CHN']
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
  const [types, setTypes] = useState<string[]>([])
  const [reversals, setReversals] = useState<'' | 'only' | 'exclude'>('')
  const [rows, setRows] = useState<CardRow[]>([])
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
        const p = await api.get<Page<CardRow>>('/api/v1/inventory/stock-card', {
          productId,
          warehouseId,
          from: iso.from,
          to: iso.to,
          docTypes: types.join(','),
          reversals,
          cursor: more ? (cursor ?? undefined) : undefined,
        })
        setRows((r) => (more ? [...r, ...p.items] : p.items))
        setCursor(p.nextCursor)
      } catch (e) {
        setErr(e)
      }
    },
    [productId, warehouseId, range, cursor, types, reversals],
  )
  useEffect(() => {
    void load(false)
  }, [productId, warehouseId, range.from, range.to, types.join(','), reversals, s.branchId])
  const showCost = s.can('cost.view')
  const label = (t: string) => DOC_TYPES[t]?.label ?? t
  const exportCsv = () => {
    const head = [
      'Thời gian',
      'Chứng từ',
      'Loại',
      'Đối tác',
      'Kho',
      'SL',
      'Tồn cuối',
      ...(showCost ? ['Giá vốn'] : []),
    ]
    const lines = rows.map((r) =>
      [
        r.txnTime,
        r.docCode,
        r.isReversal ? `Hủy chứng từ (${label(r.docType)})` : label(r.docType),
        r.partnerName ?? '',
        r.warehouseName,
        r.qtyChange,
        r.onHandAfter,
        ...(showCost ? [r.unitCost ?? ''] : []),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    )
    downloadText(`the-kho-${product?.code ?? ''}.csv`, '﻿' + [head.join(','), ...lines].join('\n'))
  }
  return (
    <div className="k-page">
      <PageHeader
        title={product ? `Thẻ kho — ${product.code} ${product.fullName}` : 'Thẻ kho'}
        actions={rows.length > 0 && <Button onClick={exportCsv}>Xuất file</Button>}
      />
      <ErrorBanner error={err} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 8 }}>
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
        <Field label="Dòng hủy chứng từ">
          <select
            className="k-select"
            aria-label="Dòng hủy chứng từ"
            value={reversals}
            onChange={(e) => setReversals(e.target.value as '' | 'only' | 'exclude')}
          >
            <option value="">Hiện cả dòng hủy</option>
            <option value="exclude">Ẩn dòng hủy</option>
            <option value="only">Chỉ dòng hủy</option>
          </select>
        </Field>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <div
        style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}
        aria-label="Lọc loại chứng từ"
      >
        {FILTER_TYPES.map((t) => (
          <Checkbox
            key={t}
            label={label(t)}
            checked={types.includes(t)}
            onChange={(v) => setTypes((x) => (v ? [...x, t] : x.filter((y) => y !== t)))}
          />
        ))}
      </div>
      {product && (
        <table className="k-table" aria-label="Thẻ kho">
          <thead>
            <tr>
              <th>Chứng từ</th>
              <th>Thời gian</th>
              <th>Loại</th>
              <th>Đối tác</th>
              <th>Kho</th>
              {showCost && <th className="k-num">Giá vốn</th>}
              <th className="k-num">SL ({product.unitName})</th>
              <th className="k-num">Tồn cuối</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const to = DOC_TYPES[r.docType]?.open(r.docId, r.docCode)
              return (
                <tr key={r.id}>
                  <td>{to ? <Link to={to}>{r.docCode}</Link> : r.docCode}</td>
                  <td>{formatDateTime(r.txnTime)}</td>
                  <td>
                    {r.isReversal ? (
                      <>
                        <Badge tone="danger">Hủy chứng từ</Badge>{' '}
                        <span className="k-muted">{label(r.docType)}</span>
                      </>
                    ) : (
                      label(r.docType)
                    )}
                  </td>
                  <td>{r.partnerName ?? ''}</td>
                  <td>{r.warehouseName}</td>
                  {showCost && <td className="k-num">{formatMoney(r.unitCost ?? '')}</td>}
                  <td className="k-num">{formatQty(r.qtyChange)}</td>
                  <td className="k-num">{formatQty(r.onHandAfter)}</td>
                </tr>
              )
            })}
            {!rows.length && (
              <tr>
                <td colSpan={8} className="k-muted">
                  Không có phát sinh trong thời gian này
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {cursor && <Button onClick={() => void load(true)}>Xem thêm</Button>}
      {!productId && <p className="k-muted">Chọn 1 mặt hàng để xem thẻ kho.</p>}
      {product && !warehouseId && warehouses.length > 1 && (
        <p className="k-muted">Cả chi nhánh: cột Tồn cuối là tồn của kho ghi trên dòng.</p>
      )}
    </div>
  )
}
