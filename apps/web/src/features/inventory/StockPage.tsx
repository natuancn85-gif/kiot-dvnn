/** Tồn kho (xem tạm — S09; S14 làm đầy đủ): tồn theo kho / cả chi nhánh, lọc còn / hết hàng, giá vốn khi có quyền. */
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Page, ProductDto, WarehouseDto } from '@kiot/api-client'
import { DataTable, ErrorBanner, PageHeader, formatMoney, formatQty } from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'

export function StockPage() {
  const s = useSession()
  const nav = useNavigate()
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [stock, setStock] = useState('in')
  const [q, setQ] = useState('')
  useEffect(() => {
    void api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => setWarehouses(r.items.filter((w) => w.branchId === s.branchId)))
  }, [s.branchId])
  const page = usePage<ProductDto>(
    (cursor) =>
      api.get<Page<ProductDto>>('/api/v1/catalog/products', {
        q,
        warehouseId,
        stock,
        type: 'GOODS',
        status: 'ALL',
        cursor,
      }),
    [q, warehouseId, stock, s.branchId],
  )
  const showCost = s.can('cost.view')
  return (
    <div className="k-page">
      <PageHeader title="Tồn kho" />
      <ErrorBanner error={page.error} />
      <DataTable
        id="stock"
        rows={page.rows.filter((p) => !p.masterUnitId)}
        rowKey={(p) => p.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(p) => nav(`/inventory/stock-card?productId=${p.id}`)}
        exportName="ton-kho"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 260 }}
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
              aria-label="Tồn"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            >
              <option value="in">Còn hàng</option>
              <option value="out">Hết hàng</option>
              <option value="below_min">Dưới định mức</option>
              <option value="">Tất cả</option>
            </select>
          </>
        }
        columns={[
          { key: 'code', title: 'Mã hàng', width: 130 },
          { key: 'fullName', title: 'Tên hàng' },
          { key: 'unitName', title: 'ĐVT', width: 90 },
          {
            key: 'onHand',
            title: 'Tồn',
            align: 'right',
            width: 110,
            render: (p) => formatQty(p.onHand ?? '0'),
          },
          ...(showCost
            ? [
                {
                  key: 'cost',
                  title: 'Giá vốn',
                  align: 'right' as const,
                  width: 120,
                  render: (p: ProductDto) => formatMoney(p.cost ?? '0'),
                },
                {
                  key: 'value',
                  title: 'Giá trị tồn',
                  align: 'right' as const,
                  width: 140,
                  render: (p: ProductDto) =>
                    formatMoney(
                      toD(p.cost ?? '0')
                        .times(p.onHand ?? '0')
                        .toDecimalPlaces(0)
                        .toString(),
                    ),
                  exportValue: (p: ProductDto) =>
                    toD(p.cost ?? '0')
                      .times(p.onHand ?? '0')
                      .toDecimalPlaces(0)
                      .toString(),
                },
              ]
            : []),
        ]}
      />
      <p className="k-muted">
        Bấm 1 dòng để xem thẻ kho. Đơn vị quy đổi (thùng, lốc…) tính theo đơn vị cơ bản.
      </p>
    </div>
  )
}
