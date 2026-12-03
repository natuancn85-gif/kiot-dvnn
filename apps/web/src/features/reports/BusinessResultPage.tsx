/**
 * KV-068: báo cáo tài chính — kết quả kinh doanh theo tháng / quý / năm: doanh thu, trả hàng, doanh thu thuần, giá vốn,
 * lợi nhuận gộp, thu nhập khác và chi phí (phiếu thu / chi có "Hạch toán vào kết quả kinh doanh"), lợi nhuận thuần.
 * Giá vốn / lợi nhuận chỉ hiện khi có quyền xem giá vốn.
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
  formatMoney,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

interface Row {
  period: string
  revenue: string
  returnValue: string
  netRevenue: string
  otherIncome: string
  expenses: string
  cogs?: string
  grossProfit?: string
  netProfit?: string
}
interface Dto {
  from: string
  to: string
  period: string
  showCost: boolean
  items: Row[]
  total: Row
  cashTypes: { direction: 'IN' | 'OUT'; type: string; amount: string }[]
}

const money = (key: keyof Row, title: string, bold = false): Column<Row> => ({
  key,
  title,
  align: 'right',
  width: 130,
  render: (x) => (bold ? <b>{formatMoney(x[key])}</b> : formatMoney(x[key])),
  exportValue: (x) => x[key] ?? '',
})

const label = (p: string) =>
  /^\d{4}-\d{2}$/.test(p)
    ? `Tháng ${p.slice(5)}/${p.slice(0, 4)}`
    : /Q/.test(p)
      ? `Quý ${p.slice(-1)}/${p.slice(0, 4)}`
      : p

export function BusinessResultPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: `${today.slice(0, 4)}-01-01`, to: today })
  const [period, setPeriod] = useState<'month' | 'quarter' | 'year'>('month')
  const [scope, setScope] = useState<'' | 'all'>('')
  const [d, setD] = useState<Dto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    let stale = false
    setErr(null)
    setLoading(true)
    void api
      .get<Dto>('/api/v1/reports/business-result', {
        from: range.from,
        to: range.to,
        period,
        branchIds: scope,
      })
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [range.from, range.to, period, scope, s.branchId])
  const cols: Column<Row>[] = [
    {
      key: 'period',
      title: 'Kỳ',
      width: 120,
      render: (x) => label(x.period),
      exportValue: (x) => label(x.period),
    },
    money('revenue', 'Doanh thu bán hàng'),
    money('returnValue', 'Giá trị trả hàng'),
    money('netRevenue', 'Doanh thu thuần', true),
    ...(d?.showCost ? [money('cogs', 'Giá vốn'), money('grossProfit', 'Lợi nhuận gộp', true)] : []),
    money('otherIncome', 'Thu nhập khác'),
    money('expenses', 'Chi phí'),
    ...(d?.showCost ? [money('netProfit', 'Lợi nhuận thuần', true)] : []),
  ]
  const sums = d ? Object.fromEntries(cols.map((c) => [c.key, c.render!(d.total)])) : undefined
  return (
    <div className="k-page">
      <PageHeader title="Kết quả kinh doanh" />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={err} />
      <DataTable
        id="business-result"
        rows={d?.items ?? []}
        rowKey={(x) => x.period}
        loading={loading}
        exportName="ket-qua-kinh-doanh"
        empty="Không có số liệu trong kỳ"
        sums={sums ? { ...sums, period: 'Tổng' } : undefined}
        toolbar={
          <>
            <select
              className="k-select"
              aria-label="Xem theo"
              value={period}
              onChange={(e) => setPeriod(e.target.value as 'month' | 'quarter' | 'year')}
            >
              <option value="month">Theo tháng</option>
              <option value="quarter">Theo quý</option>
              <option value="year">Theo năm</option>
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
      {d && d.cashTypes.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <h3>Thu nhập khác / chi phí theo loại</h3>
          <table className="k-table" data-testid="cash-types">
            <tbody>
              {d.cashTypes.map((x) => (
                <tr key={`${x.direction}${x.type}`}>
                  <td>{x.direction === 'IN' ? 'Thu' : 'Chi'}</td>
                  <td>{x.type}</td>
                  <td className="k-num">{formatMoney(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="k-muted">
        Thu nhập khác / chi phí = phiếu thu / chi có đánh dấu "Hạch toán vào kết quả kinh doanh". Chứng từ hủy
        ghi ngược ở ngày hủy.
      </p>
    </div>
  )
}
