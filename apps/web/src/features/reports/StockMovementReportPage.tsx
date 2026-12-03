/**
 * Gói 6: báo cáo hàng hóa — xuất nhập tồn theo kỳ (theo hàng, đơn vị cơ bản): tồn đầu, nhập, xuất, tồn cuối; chi tiết theo loại
 * chứng từ (nhập mua, bán, khách trả, chuyển, kiểm kho, xuất hủy…). Giá trị chỉ hiện khi có quyền xem giá vốn.
 */
import { useEffect, useMemo, useState } from 'react'
import { businessDate, toD } from '@kiot/domain-core'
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
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { CategorySelect, SumCards, sumOf } from './report-ui'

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

type Moved = '' | 'in' | 'out' | 'neg' | 'end0'

export function StockMovementReportPage() {
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const scope = useBranchScope()
  const [q, setQ] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [moved, setMoved] = useState<Moved>('')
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
          ...(scope.param ? { branchIds: scope.param } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
          ...(categoryId ? { categoryId } : {}),
        })
        .then((x) => !stale && setD(x))
        .catch((e) => !stale && setErr(e))
        .finally(() => !stale && setLoading(false))
    }, 250)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [range.from, range.to, scope.key, q, categoryId])
  const rows = useMemo(() => {
    const all = d?.items ?? []
    switch (moved) {
      case 'in':
        return all.filter((x) => !toD(x.inQty).isZero())
      case 'out':
        return all.filter((x) => !toD(x.outQty).isZero())
      case 'neg':
        return all.filter((x) => toD(x.closingQty).isNegative())
      case 'end0':
        return all.filter((x) => toD(x.closingQty).isZero())
      default:
        return all
    }
  }, [d, moved])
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
  const tq = (k: keyof Row) => sumOf(rows, (x) => x[k] as string | undefined)
  const sums: Record<string, string> = {
    code: 'Tổng',
    name: `${rows.length} mặt hàng`,
    openingQty: formatQty(tq('openingQty')),
    inQty: formatQty(tq('inQty')),
    outQty: formatQty(tq('outQty')),
    closingQty: formatQty(tq('closingQty')),
    ...(d?.showCost
      ? {
          openingValue: formatMoney(tq('openingValue')),
          inValue: formatMoney(tq('inValue')),
          outValue: formatMoney(tq('outValue')),
          closingValue: formatMoney(tq('closingValue')),
        }
      : {}),
    ...Object.fromEntries(TYPES.map(([t]) => [`type_${t}`, formatQty(sumOf(rows, (x) => x.byType[t]))])),
  }
  return (
    <div className="k-page">
      <PageHeader
        title="Xuất nhập tồn"
        actions={scope.multi ? <BranchPicker value={scope.ids} onChange={scope.setIds} /> : undefined}
      />
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
        <TextField aria-label="Tìm hàng" placeholder="Tìm mã, tên hàng, mã vạch" value={q} onChange={setQ} />
        <CategorySelect value={categoryId} onChange={setCategoryId} />
        <select
          className="k-select"
          aria-label="Phát sinh"
          value={moved}
          onChange={(e) => setMoved(e.target.value as Moved)}
        >
          <option value="">Mọi hàng có số liệu</option>
          <option value="in">Có nhập trong kỳ</option>
          <option value="out">Có xuất trong kỳ</option>
          <option value="neg">Tồn cuối âm</option>
          <option value="end0">Tồn cuối bằng 0</option>
        </select>
      </div>
      <ErrorBanner error={err} />
      {d && (
        <SumCards
          items={
            d.showCost
              ? [
                  { label: 'Giá trị tồn đầu', value: tq('openingValue'), tone: 'neutral' },
                  { label: 'Giá trị nhập', value: tq('inValue'), tone: 'good' },
                  { label: 'Giá trị xuất', value: tq('outValue'), tone: 'bad' },
                  { label: 'Giá trị tồn cuối', value: tq('closingValue'), tone: 'primary' },
                ]
              : [
                  { label: 'Tồn đầu (SL)', value: formatQty(tq('openingQty')), raw: true, tone: 'neutral' },
                  { label: 'Nhập (SL)', value: formatQty(tq('inQty')), raw: true, tone: 'good' },
                  { label: 'Xuất (SL)', value: formatQty(tq('outQty')), raw: true, tone: 'bad' },
                  { label: 'Tồn cuối (SL)', value: formatQty(tq('closingQty')), raw: true, tone: 'primary' },
                ]
          }
        />
      )}
      <DataTable
        id="stock-movement-report"
        rows={rows}
        rowKey={(x) => x.productId}
        loading={loading}
        exportName="xuat-nhap-ton"
        empty="Không có hàng phát sinh trong kỳ"
        sums={sums}
        columns={cols}
      />
      <p className="k-muted">
        Số lượng theo đơn vị cơ bản. Chứng từ bị hủy ghi ngược ở ngày hủy. Bấm "Chọn cột" để xem chi tiết theo
        loại chứng từ.
      </p>
    </div>
  )
}
