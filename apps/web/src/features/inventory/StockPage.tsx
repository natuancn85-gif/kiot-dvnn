/**
 * Tồn kho (S14, 03 B3): theo chi nhánh đang làm việc hoặc 1 kho; khách đặt, tồn khả dụng, định mức, toàn chuỗi;
 * bấm 1 dòng → chi tiết theo chi nhánh → kho (+ mở thẻ kho). Giá vốn / giá trị tồn chỉ hiện khi có quyền xem giá vốn.
 * Không màn hình nào sửa trực tiếp số tồn — muốn sửa tồn dùng Kiểm kho.
 */
import { Fragment, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Page, WarehouseDto } from '@kiot/api-client'
import { Badge, Button, DataTable, ErrorBanner, Modal, PageHeader, formatMoney, formatQty } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { flattenCategories, loadCategories } from '../catalog/shared'
import type { StockBreakdown, StockRow } from './types'

function Breakdown({ productId, onClose }: { productId: string | null; onClose: () => void }) {
  const nav = useNavigate()
  const s = useSession()
  const [d, setD] = useState<StockBreakdown | null>(null)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    setD(null)
    if (productId)
      void api.get<StockBreakdown>(`/api/v1/inventory/stock/${productId}`).then(setD).catch(setErr)
  }, [productId])
  if (!productId) return null
  const showCost = s.can('cost.view')
  return (
    <Modal open wide title={d ? `Tồn kho — ${d.code} ${d.name}` : 'Tồn kho'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <p>
            Toàn chuỗi: <b>{formatQty(d.chainOnHand)}</b> {d.unitName}
            {(d.minQty || d.maxQty) && (
              <span className="k-muted">
                {' '}
                · Định mức {d.minQty ? formatQty(d.minQty) : '—'} – {d.maxQty ? formatQty(d.maxQty) : '—'}
              </span>
            )}
          </p>
          <table className="k-table" aria-label="Tồn theo chi nhánh">
            <thead>
              <tr>
                <th>Chi nhánh / kho</th>
                <th className="k-num">Tồn kho</th>
                <th className="k-num">Khách đặt</th>
                <th className="k-num">Khả dụng</th>
                {showCost && <th className="k-num">Giá vốn</th>}
                {showCost && <th className="k-num">Giá trị tồn</th>}
              </tr>
            </thead>
            <tbody>
              {d.branches.map((b) => (
                <Fragment key={b.branchId}>
                  <tr style={{ fontWeight: 600 }}>
                    <td>
                      {b.branchName}{' '}
                      {b.isRecalculating && <Badge tone="warning">Đang tính lại giá vốn</Badge>}
                    </td>
                    <td className="k-num">{formatQty(b.onHand)}</td>
                    <td className="k-num">{formatQty(b.reserved)}</td>
                    <td className="k-num" />
                    {showCost && <td className="k-num">{formatMoney(b.avgCost ?? '')}</td>}
                    {showCost && <td className="k-num">{formatMoney(b.value ?? '')}</td>}
                  </tr>
                  {b.warehouses.map((w) => (
                    <tr key={w.warehouseId}>
                      <td style={{ paddingLeft: 24 }}>{w.warehouseName}</td>
                      <td className="k-num">{formatQty(w.onHand)}</td>
                      <td className="k-num">{formatQty(w.reserved)}</td>
                      <td className="k-num">{formatQty(w.available)}</td>
                      {showCost && <td />}
                      {showCost && <td />}
                    </tr>
                  ))}
                </Fragment>
              ))}
              {!d.branches.length && (
                <tr>
                  <td colSpan={6} className="k-muted">
                    Chưa có tồn ở chi nhánh nào
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
            <Button onClick={() => nav(`/inventory/stock-card?productId=${d.productId}`)}>Xem thẻ kho</Button>
          </div>
        </>
      )}
    </Modal>
  )
}

export function StockPage() {
  const s = useSession()
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [stock, setStock] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    void api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => setWarehouses(r.items.filter((w) => w.branchId === s.branchId)))
    void loadCategories()
      .then((c) => setCats(flattenCategories(c)))
      .catch(() => {})
  }, [s.branchId])
  const page = usePage<StockRow>(
    (cursor) =>
      api.get<Page<StockRow>>('/api/v1/inventory/stock', { q, warehouseId, categoryId, stock, cursor }),
    [q, warehouseId, categoryId, stock, s.branchId],
  )
  const showCost = s.can('cost.view')
  return (
    <div className="k-page">
      <PageHeader title="Tồn kho" />
      <ErrorBanner error={page.error} />
      <DataTable
        id="stock"
        rows={page.rows}
        rowKey={(p) => p.productId}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(p) => setOpen(p.productId)}
        exportName="ton-kho"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 240 }}
              placeholder="Tìm mã, tên hàng"
              aria-label="Tìm hàng"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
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
            <select
              className="k-select"
              aria-label="Nhóm hàng"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Mọi nhóm hàng</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              className="k-select"
              aria-label="Lọc tồn"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            >
              <option value="">Tất cả</option>
              <option value="in">Còn hàng</option>
              <option value="out">Hết hàng</option>
              <option value="below_min">Dưới định mức</option>
              <option value="above_max">Vượt định mức</option>
            </select>
          </>
        }
        columns={[
          { key: 'code', title: 'Mã hàng', width: 130 },
          { key: 'name', title: 'Tên hàng' },
          { key: 'unitName', title: 'ĐVT', width: 80 },
          {
            key: 'onHand',
            title: 'Tồn kho',
            align: 'right',
            width: 100,
            render: (p) => (
              <span style={p.belowMin ? { color: 'var(--k-danger, #c62828)', fontWeight: 600 } : undefined}>
                {formatQty(p.onHand)}
              </span>
            ),
            exportValue: (p) => p.onHand,
          },
          {
            key: 'reserved',
            title: 'Khách đặt',
            align: 'right',
            width: 90,
            render: (p) => formatQty(p.reserved),
          },
          {
            key: 'available',
            title: 'Khả dụng',
            align: 'right',
            width: 90,
            render: (p) => formatQty(p.available),
          },
          {
            key: 'minmax',
            title: 'Định mức',
            width: 110,
            render: (p) =>
              p.minQty || p.maxQty
                ? `${p.minQty ? formatQty(p.minQty) : '—'} – ${p.maxQty ? formatQty(p.maxQty) : '—'}`
                : '',
            exportValue: (p) => `${p.minQty ?? ''}-${p.maxQty ?? ''}`,
          },
          {
            key: 'chainOnHand',
            title: 'Toàn chuỗi',
            align: 'right',
            width: 100,
            render: (p) => formatQty(p.chainOnHand),
          },
          ...(showCost
            ? [
                {
                  key: 'cost',
                  title: 'Giá vốn',
                  align: 'right' as const,
                  width: 110,
                  render: (p: StockRow) => formatMoney(p.cost ?? ''),
                },
                {
                  key: 'value',
                  title: 'Giá trị tồn',
                  align: 'right' as const,
                  width: 130,
                  render: (p: StockRow) => formatMoney(p.value ?? ''),
                },
              ]
            : []),
        ]}
      />
      <p className="k-muted">
        Số theo đơn vị cơ bản. Bấm 1 dòng để xem tồn từng chi nhánh / kho. Sửa tồn: lập phiếu Kiểm kho.
      </p>
      <Breakdown productId={open} onClose={() => setOpen(null)} />
    </div>
  )
}
