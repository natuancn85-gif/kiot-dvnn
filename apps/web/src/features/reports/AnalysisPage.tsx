/**
 * Phân tích kinh doanh (KV-039): so kỳ này với kỳ liền trước cùng độ dài, ngày bán chạy trong tuần, top 10 hàng / nhóm hàng /
 * nhân viên. Chỉ đọc các báo cáo bán hàng sẵn có (mỗi phần theo đúng quyền của báo cáo đó — thiếu quyền thì phần đó ẩn).
 */
import { useEffect, useState } from 'react'
import { businessDate, toD } from '@kiot/domain-core'
import { DateRangePicker, ErrorBanner, PageHeader, type DateRange } from '@kiot/ui'
import { api } from '../../lib/api'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { type Bar, BarChart } from './BarChart'
import { byWeekday, changeText, prevRange } from './analysis'
import { top10 } from './PartnerReportPage'
import { SumCards, sumOf } from './report-ui'
import { RECALC_NOTE, type SalesReportRow } from './types'

interface Dto {
  showCost: boolean
  costRecalculating?: boolean
  items: SalesReportRow[]
}
type Group = 'day' | 'product' | 'category' | 'staff'

function Section({ title, bars }: { title: string; bars: Bar[] }) {
  return (
    <section style={{ marginTop: '1.25rem' }}>
      <h2 style={{ fontSize: '1.1429rem', margin: '0 0 0.5rem' }}>{title}</h2>
      <BarChart title={title} bars={bars} />
    </section>
  )
}

export function AnalysisPage() {
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const scope = useBranchScope()
  const [cur, setCur] = useState<Partial<Record<Group, Dto | null>>>({})
  const [prev, setPrev] = useState<Dto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const before = prevRange(range.from, range.to)
  useEffect(() => {
    let stale = false
    setLoading(true)
    setErr(null)
    const get = (groupBy: Group, r: { from: string; to: string }) =>
      api.get<Dto>('/api/v1/reports/sales', {
        from: r.from,
        to: r.to,
        groupBy,
        ...(scope.param ? { branchIds: scope.param } : {}),
      })
    // Phần nào không có quyền (403) thì bỏ qua phần đó, không chặn cả trang.
    const soft = (p: Promise<Dto>) => p.catch(() => null)
    void Promise.all([
      get('day', range),
      soft(get('day', before)),
      soft(get('product', range)),
      soft(get('category', range)),
      soft(get('staff', range)),
    ])
      .then(([day, dayPrev, product, category, staff]) => {
        if (stale) return
        setCur({ day, product, category, staff })
        setPrev(dayPrev)
      })
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [range.from, range.to, scope.key])

  const day = cur.day?.items ?? []
  const total = (rows: SalesReportRow[], k: keyof SalesReportRow) =>
    sumOf(rows, (x) => x[k] as string | undefined)
  const net = total(day, 'netRevenue')
  const count = total(day, 'invoiceCount')
  const pNet = total(prev?.items ?? [], 'netRevenue')
  const pCount = total(prev?.items ?? [], 'invoiceCount')
  const avg = (n: string, c: string) =>
    toD(c).isZero() ? '0' : toD(n).div(toD(c)).toDecimalPlaces(0).toString()
  const showCost = !!cur.day?.showCost
  const gp = total(day, 'grossProfit')
  const pGp = total(prev?.items ?? [], 'grossProfit')
  const hasPrev = !!prev
  const sub = (a: string, b: string) => (hasPrev ? changeText(a, b) : undefined)
  const d = (v: string) => v.split('-').reverse().join('/')
  return (
    <div className="k-page">
      <PageHeader
        title="Phân tích kinh doanh"
        actions={scope.multi ? <BranchPicker value={scope.ids} onChange={scope.setIds} /> : undefined}
      />
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
        <span className="k-muted">
          So với kỳ trước: {d(before.from)} – {d(before.to)}
        </span>
      </div>
      <ErrorBanner error={err} />
      {showCost && cur.day?.costRecalculating && <div className="k-alert k-alert--info">{RECALC_NOTE}</div>}
      {cur.day && (
        <SumCards
          testId="analysis-sums"
          items={[
            { label: 'Doanh thu thuần', value: net, tone: 'primary', sub: sub(net, pNet) },
            { label: 'Số hóa đơn', value: count, raw: true, tone: 'neutral', sub: sub(count, pCount) },
            {
              label: 'Trung bình mỗi hóa đơn',
              value: avg(net, count),
              tone: 'neutral',
              sub: sub(avg(net, count), avg(pNet, pCount)),
            },
            { label: 'Trả hàng', value: total(day, 'returnValue'), tone: 'bad' },
            ...(showCost
              ? [
                  {
                    label: 'Lợi nhuận gộp',
                    value: gp,
                    tone: 'good' as const,
                    sub: [
                      toD(net).isZero()
                        ? null
                        : `Tỷ suất ${toD(gp).div(toD(net)).times(100).toDecimalPlaces(1).toString().replace('.', ',')}%`,
                      sub(gp, pGp),
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  },
                ]
              : []),
          ]}
        />
      )}
      {!loading && cur.day && !day.length && <p className="k-muted">Không có số liệu bán hàng trong kỳ.</p>}
      {day.length > 0 && (
        <>
          <Section title="Doanh thu thuần trung bình theo thứ trong tuần" bars={byWeekday(day)} />
          {cur.product && cur.product.items.length > 0 && (
            <Section
              title="Top 10 hàng bán chạy (doanh thu thuần)"
              bars={top10(cur.product.items, (x) => x.netRevenue)}
            />
          )}
          {showCost && cur.product && cur.product.items.length > 0 && (
            <Section
              title="Top 10 hàng lãi nhiều nhất (lợi nhuận gộp)"
              bars={top10(cur.product.items, (x) => x.grossProfit ?? '0')}
            />
          )}
          {cur.category && cur.category.items.length > 0 && (
            <Section
              title="Top 10 nhóm hàng (doanh thu thuần)"
              bars={top10(cur.category.items, (x) => x.netRevenue)}
            />
          )}
          {cur.staff && cur.staff.items.length > 0 && (
            <Section
              title="Top 10 nhân viên bán hàng (doanh thu thuần)"
              bars={top10(cur.staff.items, (x) => x.netRevenue)}
            />
          )}
        </>
      )}
    </div>
  )
}
