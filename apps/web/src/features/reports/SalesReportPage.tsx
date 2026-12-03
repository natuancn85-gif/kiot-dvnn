/**
 * Báo cáo bán hàng (S17, tối thiểu lát 2): theo ngày / chi nhánh / hàng hóa, khoảng ngày ≤ 1 năm, chi nhánh này hoặc toàn
 * chuỗi; Gói 6: theo nhân viên bán / kênh bán. `profit` = cùng dữ liệu, mở sẵn cột giá vốn / lợi nhuận gộp (chỉ khi có quyền xem giá vốn).
 */
import { useEffect, useState } from 'react'
import { businessDate, toD } from '@kiot/domain-core'
import {
  DataTable,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  formatMoney,
  formatQty,
  type DateRange,
  type Column,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { BarChart } from './BarChart'
import { RECALC_NOTE, type SalesReportRow } from './types'

type GroupBy = 'day' | 'branch' | 'product' | 'staff' | 'channel'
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
  staff: 'Nhân viên bán',
  channel: 'Kênh bán',
}

export function SalesReportPage({ profit = false }: { profit?: boolean }) {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [groupBy, setGroupBy] = useState<GroupBy>(profit ? 'product' : 'day')
  const [scope, setScope] = useState<'' | 'all'>('')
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
        branchIds: scope,
      })
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [range.from, range.to, groupBy, scope, s.branchId, profit])
  const rows = d?.items ?? []
  const total = (k: keyof SalesReportRow) =>
    rows.reduce((t, x) => t.plus(toD((x[k] as string | undefined) ?? '0')), toD(0)).toString()
  const cols: Column<SalesReportRow>[] = [
    {
      key: 'label',
      title: LABEL[groupBy],
      render: (x) => (groupBy === 'day' ? x.label.split('-').reverse().join('/') : x.label),
    },
    ...(groupBy === 'product'
      ? [
          { key: 'unitName', title: 'ĐVT', width: 70 },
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
        ]),
    money('revenue', 'Doanh thu'),
    money('returnValue', 'Trả hàng'),
    money('netRevenue', 'DT thuần'),
    ...(d?.showCost ? [money('cogs', 'Giá vốn'), money('grossProfit', 'Lợi nhuận gộp')] : []),
  ]
  return (
    <div className="k-page">
      <PageHeader title={profit ? 'Báo cáo lợi nhuận' : 'Báo cáo bán hàng'} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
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
        toolbar={
          <>
            <select
              className="k-select"
              aria-label="Xem theo"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupBy)}
            >
              <option value="day">Theo ngày</option>
              <option value="branch">Theo chi nhánh</option>
              <option value="product">Theo hàng hóa</option>
              <option value="staff">Theo nhân viên</option>
              <option value="channel">Theo kênh bán</option>
            </select>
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
      {rows.length > 0 && (
        <p data-testid="sales-report-total">
          Tổng doanh thu thuần: <b>{formatMoney(total('netRevenue'))}</b>
          {d?.showCost && (
            <>
              {' '}
              · Lợi nhuận gộp: <b>{formatMoney(total('grossProfit'))}</b>
            </>
          )}
        </p>
      )}
    </div>
  )
}
