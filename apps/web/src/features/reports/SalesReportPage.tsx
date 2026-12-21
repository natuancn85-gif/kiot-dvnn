/**
 * Báo cáo bán hàng (S17, tối thiểu lát 2): theo ngày / chi nhánh / hàng hóa, khoảng ngày ≤ 1 năm, chi nhánh này hoặc toàn
 * chuỗi; Gói 6: theo nhân viên bán / kênh bán. `profit` = cùng dữ liệu, mở sẵn cột giá vốn / lợi nhuận gộp (chỉ khi có quyền xem giá vốn).
 */
import { useEffect, useMemo, useState } from 'react'
import { businessDate, toD } from '@kiot/domain-core'
import {
  Button,
  Checkbox,
  DataTable,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  TextField,
  formatMoney,
  formatQty,
  printHtml,
  type DateRange,
  type Column,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { BarChart } from './BarChart'
import { CategorySelect, SumCards, matchText, sumOf, useDebounced } from './report-ui'
import { reportPrintHtml } from './report-print'
import { RECALC_NOTE, type SalesReportRow } from './types'

type GroupBy = 'day' | 'branch' | 'product' | 'category' | 'staff' | 'channel' | 'priceBook'
interface SalesReportDto {
  from: string
  to: string
  groupBy: GroupBy
  showCost: boolean
  costRecalculating: boolean
  items: SalesReportRow[]
}

const money = (key: keyof SalesReportRow, title: string): Column<SalesReportRow> => ({
  key,
  title,
  align: 'right',
  width: 130,
  render: (x) => formatMoney(x[key] as string | undefined),
})

const LABEL: Record<GroupBy, string> = {
  day: 'Ngày',
  branch: 'Chi nhánh',
  product: 'Hàng hóa',
  category: 'Nhóm hàng',
  staff: 'Nhân viên bán',
  channel: 'Kênh bán',
  priceBook: 'Bảng giá',
}

export function SalesReportPage({ profit = false }: { profit?: boolean }) {
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [groupBy, setGroupBy] = useState<GroupBy>(profit ? 'product' : 'day')
  const scope = useBranchScope()
  const [q, setQ] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [onlyLoss, setOnlyLoss] = useState(false)
  const dq = useDebounced(q.trim())
  const byProduct = groupBy === 'product' || groupBy === 'category'
  const [d, setD] = useState<SalesReportDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    // Đổi "Xem theo" nhanh: bỏ kết quả của lần tải cũ về muộn (trước đây bảng hiện số theo ngày dưới tiêu đề "Hàng hóa").
    let stale = false
    setErr(null)
    setLoading(true)
    void api
      .get<SalesReportDto>(profit ? '/api/v1/reports/profit' : '/api/v1/reports/sales', {
        from: range.from,
        to: range.to,
        groupBy,
        ...(scope.param ? { branchIds: scope.param } : {}),
        // Tìm hàng / nhóm hàng lọc ở máy chủ (như ô tìm hàng); cách xem khác lọc ngay trên các dòng đã tải.
        ...(byProduct && dq ? { q: dq } : {}),
        ...(byProduct && categoryId ? { categoryId } : {}),
      })
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [range.from, range.to, groupBy, scope.key, profit, byProduct ? dq : '', byProduct ? categoryId : ''])
  const rows = useMemo(() => {
    let r = d?.items ?? []
    if (!byProduct && q.trim()) r = r.filter((x) => matchText(x.label, q))
    if (onlyLoss && d?.showCost) r = r.filter((x) => toD(x.grossProfit ?? '0').isNegative())
    return r
  }, [d, byProduct, q, onlyLoss])
  const total = (k: keyof SalesReportRow) => sumOf(rows, (x) => x[k] as string | undefined)
  const dayLabel = (x: SalesReportRow) => x.label.split('-').reverse().join('/')
  const cols: Column<SalesReportRow>[] = [
    {
      key: 'label',
      title: LABEL[groupBy],
      render: (x) => (groupBy === 'day' ? dayLabel(x) : x.label),
      exportValue: (x) => (groupBy === 'day' ? dayLabel(x) : x.label),
    },
    ...(groupBy === 'product'
      ? [
          { key: 'categoryName', title: 'Nhóm hàng', width: 150, hidden: true },
          { key: 'unitName', title: 'ĐVT', width: 70 },
          {
            key: 'qty',
            title: 'SL thuần',
            align: 'right' as const,
            width: 100,
            render: (x: SalesReportRow) => formatQty(x.qty),
          },
        ]
      : groupBy === 'category'
        ? [
            { key: 'productCount', title: 'Số mặt hàng', align: 'right' as const, width: 110 },
            {
              key: 'qty',
              title: 'SL thuần',
              align: 'right' as const,
              width: 100,
              render: (x: SalesReportRow) => formatQty(x.qty),
            },
          ]
        : [
            { key: 'invoiceCount', title: 'Số HĐ', align: 'right' as const, width: 80 },
            { key: 'returnCount', title: 'Số phiếu trả', align: 'right' as const, width: 100 },
            ...(groupBy === 'day' || groupBy === 'branch' ? [money('discount', 'Giảm giá')] : []),
          ]),
    money('revenue', 'Doanh thu'),
    money('returnValue', 'Trả hàng'),
    money('netRevenue', 'DT thuần'),
    ...(d?.showCost ? [money('cogs', 'Giá vốn'), money('grossProfit', 'Lợi nhuận gộp')] : []),
  ]
  const sums: Record<string, string> = {
    label: `Tổng (${rows.length} dòng)`,
    revenue: formatMoney(total('revenue')),
    returnValue: formatMoney(total('returnValue')),
    netRevenue: formatMoney(total('netRevenue')),
    ...(groupBy === 'day' || groupBy === 'branch' ? { discount: formatMoney(total('discount')) } : {}),
    ...(byProduct
      ? { qty: formatQty(total('qty')) }
      : { invoiceCount: total('invoiceCount'), returnCount: total('returnCount') }),
    ...(d?.showCost
      ? { cogs: formatMoney(total('cogs')), grossProfit: formatMoney(total('grossProfit')) }
      : {}),
  }
  /** KV-065: bản in khổ A4 của đúng bảng đang xem (cột, dòng đã lọc, dòng tổng). */
  const shown = cols.filter((c) => !c.hidden)
  const printReport = () =>
    printHtml(
      reportPrintHtml({
        title: profit ? 'BÁO CÁO LỢI NHUẬN' : 'BÁO CÁO BÁN HÀNG',
        sub: `${LABEL[groupBy]} · ${range.from.split('-').reverse().join('/')} – ${range.to.split('-').reverse().join('/')}`,
        head: shown.map((c) => ({ title: String(c.title), right: c.align === 'right' })),
        rows: rows.map((x) =>
          shown.map((c) => {
            const v = c.render ? c.render(x) : (x as unknown as Record<string, unknown>)[c.key as string]
            return typeof v === 'string' || typeof v === 'number' ? String(v) : ''
          }),
        ),
        foot: shown.map((c) => sums[c.key as string] ?? ''),
      }),
    )
  const net = total('netRevenue')
  const gp = total('grossProfit')
  return (
    <div className="k-page">
      <PageHeader
        title={profit ? 'Báo cáo lợi nhuận' : 'Báo cáo bán hàng'}
        actions={
          <>
            {scope.multi && <BranchPicker value={scope.ids} onChange={scope.setIds} />}
            <Button onClick={printReport} disabled={!rows.length}>
              In
            </Button>
          </>
        }
      />
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
        <select
          className="k-select"
          aria-label="Xem theo"
          value={groupBy}
          onChange={(e) => setGroupBy(e.target.value as GroupBy)}
        >
          <option value="day">Theo ngày</option>
          {scope.multi && <option value="branch">Theo chi nhánh</option>}
          <option value="product">Theo hàng hóa</option>
          <option value="category">Theo nhóm hàng</option>
          <option value="staff">Theo nhân viên</option>
          <option value="channel">Theo kênh bán</option>
          <option value="priceBook">Theo bảng giá</option>
        </select>
        {groupBy !== 'day' && (
          <TextField
            aria-label="Tìm"
            placeholder={
              byProduct
                ? 'Tìm mã, tên hàng, mã vạch'
                : groupBy === 'staff'
                  ? 'Tìm nhân viên'
                  : groupBy === 'channel'
                    ? 'Tìm kênh bán'
                    : groupBy === 'priceBook'
                      ? 'Tìm bảng giá'
                      : 'Tìm chi nhánh'
            }
            value={q}
            onChange={setQ}
          />
        )}
        {byProduct && <CategorySelect value={categoryId} onChange={setCategoryId} />}
        {d?.showCost && groupBy !== 'day' && (
          <Checkbox label="Chỉ dòng lỗ" checked={onlyLoss} onChange={setOnlyLoss} />
        )}
      </div>
      <ErrorBanner error={err} />
      {d?.showCost && d.costRecalculating && (
        <div className="k-alert k-alert--info" data-testid="recalc-banner">
          {RECALC_NOTE}
        </div>
      )}
      {profit && d && !d.showCost && (
        <p className="k-muted">Bạn không có quyền xem giá vốn nên không xem được lợi nhuận.</p>
      )}
      {d && (
        <SumCards
          testId="sales-report-total"
          items={[
            { label: 'Doanh thu', value: total('revenue'), tone: 'neutral' },
            { label: 'Trả hàng', value: total('returnValue'), tone: 'bad' },
            { label: 'Doanh thu thuần', value: net, tone: 'primary' },
            ...(d.showCost
              ? [
                  { label: 'Giá vốn', value: total('cogs'), tone: 'neutral' as const },
                  {
                    label: 'Lợi nhuận gộp',
                    value: gp,
                    tone: 'good' as const,
                    sub: toD(net).isZero()
                      ? undefined
                      : `Tỷ suất ${toD(gp).div(toD(net)).times(100).toDecimalPlaces(1).toString().replace('.', ',')}%`,
                  },
                ]
              : []),
          ]}
        />
      )}
      {groupBy === 'day' && rows.length > 1 && (
        <BarChart
          title="Doanh thu thuần theo ngày"
          labelEvery={Math.max(1, Math.ceil(rows.length / 12))}
          bars={rows.map((x) => ({
            key: x.key,
            label: x.label.slice(8) + '/' + x.label.slice(5, 7),
            value: x.netRevenue,
          }))}
        />
      )}
      <DataTable
        id={profit ? 'profit-report' : 'sales-report'}
        rows={rows}
        rowKey={(x) => x.key}
        loading={loading}
        exportName={profit ? 'loi-nhuan' : 'bao-cao-ban-hang'}
        empty={q.trim() || categoryId ? 'Không có dòng khớp bộ lọc' : 'Không có số liệu trong kỳ'}
        sums={sums}
        columns={cols}
      />
    </div>
  )
}
