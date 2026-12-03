/**
 * Gói 6: báo cáo hàng hóa — xuất nhập tồn theo kỳ (theo hàng, đơn vị cơ bản): tồn đầu, nhập, xuất, tồn cuối; chi tiết theo loại
 * chứng từ (nhập mua, bán, khách trả, chuyển, kiểm kho, xuất hủy…). Giá trị chỉ hiện khi có quyền xem giá vốn.
 */
import { useEffect, useState } from 'react'
import { businessDate } from '@kiot/domain-core'
import {
  type Column,
  DataTable,
  type DateRange,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  TextField,
  formatMoney,
  formatQty,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

interface Row {
  productId: string
  code: string
  name: string
  unitName: string
  openingQty: string
  inQty: string
  outQty: string
  closingQty: string
  byType: Record<string, string>
  openingValue?: string
  inValue?: string
  outValue?: string
  closingValue?: string
}
interface Dto {
  from: string
  to: string
  showCost: boolean
  items: Row[]
}

/** Loại chứng từ → tên cột chi tiết. */
const TYPES: [string, string][] = [
  ['PN', 'Nhập hàng'],
  ['THN', 'Trả hàng nhập'],
  ['HD', 'Bán'],
  ['TH', 'Khách trả'],
  ['CH', 'Chuyển đi'],
  ['CHN', 'Nhận chuyển'],
  ['KK', 'Kiểm kho'],
  ['XH', 'Xuất hủy'],
  ['XD', 'Xuất dùng'],
]

const qty = (key: keyof Row, title: string, hidden = false): Column<Row> => ({
  key,
  title,
  align: 'right',
  width: 100,
  hidden,
  render: (x) => formatQty(x[key] as string),
})
const money = (key: keyof Row, title: string): Column<Row> => ({
  key,
  title,
  align: 'right',
  width: 130,
  render: (x) => formatMoney(x[key] as string | undefined),
})

export function StockMovementReportPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [scope, setScope] = useState<'' | 'all'>('')
  const [q, setQ] = useState('')
  const [d, setD] = useState<Dto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    let stale = false
    const t = setTimeout(() => {
      setErr(null)
      setLoading(true)
      void api
        .get<Dto>('/api/v1/reports/stock-movement', {
          from: range.from,
          to: range.to,
          branchIds: scope,
          ...(q.trim() ? { q: q.trim() } : {}),
        })
        .then((x) => !stale && setD(x))
        .catch((e) => !stale && setErr(e))
        .finally(() => !stale && setLoading(false))
    }, 250)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [range.from, range.to, scope, q, s.branchId])
  const cols: Column<Row>[] = [
    { key: 'code', title: 'Mã hàng', width: 110 },
    { key: 'name', title: 'Tên hàng' },
    { key: 'unitName', title: 'ĐVT', width: 70 },
    qty('openingQty', 'Tồn đầu'),
    ...(d?.showCost ? [money('openingValue', 'Giá trị đầu')] : []),
    qty('inQty', 'SL nhập'),
    ...(d?.showCost ? [money('inValue', 'Giá trị nhập')] : []),
    qty('outQty', 'SL xuất'),
    ...(d?.showCost ? [money('outValue', 'Giá trị xuất')] : []),
    qty('closingQty', 'Tồn cuối'),
    ...(d?.showCost ? [money('closingValue', 'Giá trị cuối')] : []),
    ...TYPES.map(([t, title]): Column<Row> => ({
      key: `type_${t}`,
      title,
      align: 'right',
      width: 100,
      hidden: true,
      render: (x) => (x.byType[t] ? formatQty(x.byType[t]) : ''),
      exportValue: (x) => x.byType[t] ?? '',
    })),
  ]
  return (
    <div className="k-page">
      <PageHeader title="Xuất nhập tồn" />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={err} />
      <DataTable
        id="stock-movement-report"
        rows={d?.items ?? []}
        rowKey={(x) => x.productId}
        loading={loading}
        exportName="xuat-nhap-ton"
        empty="Không có hàng phát sinh trong kỳ"
        toolbar={
          <>
            <TextField aria-label="Tìm hàng" placeholder="Mã, tên hàng" value={q} onChange={setQ} />
            {(s.me?.branches.length ?? 0) > 1 && (
              <select
                className="k-select"
                aria-label="Phạm vi"
                value={scope}
                onChange={(e) => setScope(e.target.value as '' | 'all')}
              >
                <option value="">Chi nhánh đang làm</option>
                <option value="all">Toàn chuỗi</option>
              </select>
            )}
          </>
        }
        columns={cols}
      />
      <p className="k-muted">
        Số lượng theo đơn vị cơ bản. Chứng từ bị hủy ghi ngược ở ngày hủy. Bấm "Chọn cột" để xem chi tiết theo
        loại chứng từ.
      </p>
    </div>
  )
}
