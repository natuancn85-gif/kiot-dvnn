/**
 * Trang Tổng quan (S17, làm lại 12/2026): số chính hôm nay / tháng; biểu đồ doanh thu theo ngày so với tháng trước,
 * theo giờ, theo nhóm hàng, theo cách thanh toán, theo thứ trong tuần, theo chi nhánh; top hàng / top khách; cảnh báo.
 * Phạm vi: chi nhánh đang làm, tất cả, hoặc từng chi nhánh (theo quyền). Giá vốn / lợi nhuận chỉ khi có quyền xem giá vốn.
 */
import { useEffect, useState } from 'react'
import { toD } from '@kiot/domain-core'
import {
  Card,
  DATE_PRESETS,
  type DateRange,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  formatMoney,
  formatQty,
  isoToVn,
} from '@kiot/ui'
import { businessDate } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { CountUp } from '../../lib/CountUp'
import { useSession } from '../../lib/session'
import { BarChart } from './BarChart'
import { Donut, HBarList, LineChart } from './Charts'
import { type DashboardDto, METHOD_NAMES, type PeriodSummary, RECALC_NOTE } from './types'

function Stat({
  label,
  value,
  sub,
  trend,
}: {
  label: string
  value: string
  sub?: string
  trend?: 'up' | 'down'
}) {
  return (
    <div className="k-stat">
      <div className="k-stat__label">{label}</div>
      <div className="k-stat__value">
        <CountUp text={value} />
      </div>
      {sub && (
        <div className={`k-stat__sub${trend ? ` k-stat__sub--${trend}` : ''}`}>
          {trend === 'up' ? '▲ ' : trend === 'down' ? '▼ ' : ''}
          {sub}
        </div>
      )}
    </div>
  )
}

/** "+12% so với hôm qua" (hôm qua = 0 → không so). */
function compare(now: string, before: string, what: string): { text: string; trend?: 'up' | 'down' } {
  const b = toD(before)
  if (b.isZero()) return { text: `${what}: 0` }
  const pct = toD(now).minus(b).div(b.abs()).times(100).toDecimalPlaces(0)
  return {
    text: `${pct.isNegative() ? '' : '+'}${pct.toString()}% so với ${what.toLowerCase()}`,
    trend: pct.isNegative() ? 'down' : pct.isZero() ? undefined : 'up',
  }
}

/** Doanh thu thuần tháng trước tính đến cùng ngày (để so lũy kế công bằng). */
function prevMonthToDate(d: DashboardDto): string {
  const day = d.date.slice(8)
  return d.prevDaily
    .filter((x) => x.date.slice(8) <= day)
    .reduce((t, x) => t.plus(toD(x.netRevenue)), toD(0))
    .toString()
}

function Kpis({ d, showCost, label }: { d: DashboardDto; showCost: boolean; label: string }) {
  const t: PeriodSummary = d.today
  const c1 = compare(t.netRevenue, d.yesterday.netRevenue, 'Hôm qua')
  const c2 = d.prevPeriod
    ? compare(d.month.netRevenue, d.prevPeriod.netRevenue, 'Kỳ trước')
    : compare(d.month.netRevenue, prevMonthToDate(d), 'Cùng kỳ tháng trước')
  return (
    <div className="k-stats k-stats--bento" data-testid="kpis">
      <Stat
        label="Doanh thu thuần hôm nay"
        value={formatMoney(t.netRevenue)}
        sub={c1.text}
        trend={c1.trend}
      />
      <Stat label="Số hóa đơn" value={t.invoiceCount} sub={`Hôm qua: ${d.yesterday.invoiceCount}`} />
      <Stat label="Trả hàng" value={formatMoney(t.returnValue)} sub={`${t.returnCount} phiếu`} />
      <Stat label="Chứng từ hủy hôm nay" value={t.cancelledCount} />
      <Stat
        label={`Doanh thu thuần ${label}`}
        value={formatMoney(d.month.netRevenue)}
        sub={c2.text}
        trend={c2.trend}
      />
      {showCost && t.grossProfit !== undefined && (
        <Stat
          label="Lợi nhuận gộp hôm nay"
          value={formatMoney(t.grossProfit)}
          sub={`${cap(label)}: ${formatMoney(d.month.grossProfit)}`}
        />
      )}
    </div>
  )
}

const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật']

/** Doanh thu thuần cộng theo thứ trong tuần (tháng này). */
function byWeekday(daily: DashboardDto['daily']) {
  const sums = WEEKDAYS.map(() => toD(0))
  for (const x of daily) {
    const w = (new Date(`${x.date}T00:00:00Z`).getUTCDay() + 6) % 7
    sums[w] = sums[w]!.plus(toD(x.netRevenue))
  }
  return sums.map((v, i) => ({
    key: String(i),
    label: WEEKDAYS[i]!.replace('Thứ ', 'T').replace('Chủ nhật', 'CN'),
    value: v.toString(),
    tip: `${WEEKDAYS[i]} · ${formatMoney(v.toString())}`,
  }))
}

function daysIn(ym: string): number {
  const [y, m] = ym.split('-').map((x) => Number.parseInt(x, 10))
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate()
}

/** Khoảng tự chọn: so từng ngày của kỳ với ngày cùng vị trí của kỳ trước (cùng độ dài). */
function RangeCompare({ d }: { d: DashboardDto }) {
  const days: string[] = []
  for (let x = d.range.from; x <= d.range.to; x = addDay(x)) days.push(x)
  const cur = new Map(d.daily.map((x) => [x.date, x.netRevenue]))
  const prev = new Map(d.prevDaily.map((x) => [x.date, x.netRevenue]))
  const prevDays: string[] = []
  for (let x = d.range.prevFrom; prevDays.length < days.length; x = addDay(x)) prevDays.push(x)
  const labels = days.map((x) => isoToVn(x).slice(0, 5))
  return (
    <LineChart
      title="Doanh thu thuần theo ngày — kỳ đã chọn so với kỳ trước"
      labels={labels}
      labelEvery={Math.max(1, Math.ceil(days.length / 8))}
      tipLabel={(i) => `${isoToVn(days[i]!)} (kỳ trước ${isoToVn(prevDays[i]!)})`}
      series={[
        { name: 'Kỳ đã chọn', color: 'var(--k-primary)', values: days.map((x) => cur.get(x) ?? '0') },
        {
          name: 'Kỳ trước',
          color: '#a8a29e',
          dashed: true,
          values: prevDays.map((x) => prev.get(x) ?? '0'),
        },
      ]}
    />
  )
}

const addDay = (x: string) => {
  const t = new Date(`${x}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + 1)
  return t.toISOString().slice(0, 10)
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)

/** Nhãn khoảng ngày cho tiêu đề thẻ: "tháng này", "7 ngày qua" hoặc "01/12 – 04/12". */
function rangeLabel(r: DateRange, today: string): string {
  const p = DATE_PRESETS.find((x) => {
    const v = x.range(today)
    return v.from === r.from && v.to === r.to
  })
  if (p) return p.label.toLowerCase()
  return r.from === r.to ? `ngày ${isoToVn(r.from)}` : `${isoToVn(r.from).slice(0, 5)} – ${isoToVn(r.to)}`
}

function DailyCompare({ d }: { d: DashboardDto }) {
  if (d.range.custom) return <RangeCompare d={d} />
  const today = Number.parseInt(d.date.slice(8), 10)
  const prevYm = d.prevDaily[0]?.date.slice(0, 7)
  const len = Math.max(today, prevYm ? daysIn(prevYm) : 0, daysIn(d.date.slice(0, 7)))
  const cur = new Map(d.daily.map((x) => [Number.parseInt(x.date.slice(8), 10), x.netRevenue]))
  const prev = new Map(d.prevDaily.map((x) => [Number.parseInt(x.date.slice(8), 10), x.netRevenue]))
  const labels = Array.from({ length: len }, (_, i) => String(i + 1))
  const prevLen = prevYm ? daysIn(prevYm) : 0
  return (
    <LineChart
      title="Doanh thu thuần theo ngày — tháng này so với tháng trước"
      labels={labels}
      labelEvery={5}
      tipLabel={(i) => `Ngày ${i + 1}`}
      series={[
        {
          name: 'Tháng này',
          color: 'var(--k-primary)',
          values: labels.map((_, i) => (i + 1 <= today ? (cur.get(i + 1) ?? '0') : undefined)),
        },
        {
          name: 'Tháng trước',
          color: '#a8a29e',
          dashed: true,
          values: labels.map((_, i) => (i + 1 <= prevLen ? (prev.get(i + 1) ?? '0') : undefined)),
        },
      ]}
    />
  )
}

/** Lời chào đầu trang theo giờ trong ngày. */
function greeting(): string {
  const h = new Date().getHours()
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
}

function CardHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="k-card__head">
      <h3>{title}</h3>
      {note && <small>{note}</small>}
    </div>
  )
}

export function DashboardPage() {
  const s = useSession()
  const scope = useBranchScope()
  const [d, setD] = useState<DashboardDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const today = businessDate(new Date())
  const monthRange = DATE_PRESETS.find((p) => p.key === 'month')!.range(today)
  const [range, setRange] = useState<DateRange>(monthRange)
  const isMonth = range.from === monthRange.from && range.to === monthRange.to
  const label = rangeLabel(range, today)
  const allowed = s.can('report.dashboard.view')
  useEffect(() => {
    if (!allowed) return
    let stale = false
    setErr(null)
    void api
      .get<DashboardDto>('/api/v1/reports/dashboard', {
        ...(scope.param ? { branchIds: scope.param } : {}),
        ...(isMonth ? {} : { from: range.from, to: range.to }),
      })
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
    return () => {
      stale = true
    }
  }, [scope.key, allowed, range.from, range.to])
  if (!allowed)
    return (
      <div className="k-page">
        <PageHeader title="Tổng quan" />
        <Card>
          Xin chào <b>{s.me?.user.displayName}</b>. Bạn không có quyền xem số liệu tổng quan — dùng menu bên
          trái để làm việc.
        </Card>
      </div>
    )
  return (
    <div className="k-page">
      <p className="k-hello">
        {greeting()}, <em>{s.me?.user.displayName}</em>
      </p>
      <PageHeader
        title="Tổng quan"
        actions={
          <div className="k-dash-filters">
            <DateRangePicker value={range} onChange={setRange} label="Thời gian" />
            {scope.multi && <BranchPicker value={scope.ids} onChange={scope.setIds} testId="dash-branches" />}
          </div>
        }
      />
      <ErrorBanner error={err} />
      {d?.showCost && d.costRecalculating && (
        <div className="k-alert k-alert--info" data-testid="recalc-banner">
          {RECALC_NOTE}
        </div>
      )}
      {d && (
        <>
          <Kpis d={d} showCost={d.showCost} label={label} />
          <div className="k-bento">
            <Card>
              <CardHead
                title="Doanh thu thuần theo ngày"
                note={`${cap(label)} · rê chuột để xem từng ngày`}
              />
              <DailyCompare d={d} />
            </Card>
            <Card>
              <CardHead title="Doanh thu thuần theo giờ" note={d.range.custom ? cap(label) : 'Hôm nay'} />
              {d.hourly.every((h) => toD(h.netRevenue).isZero()) ? (
                <p className="k-muted">
                  {d.range.custom ? 'Không có hóa đơn trong khoảng này.' : 'Hôm nay chưa có hóa đơn.'}
                </p>
              ) : (
                <BarChart
                  title="Doanh thu thuần theo giờ"
                  labelEvery={3}
                  bars={d.hourly.map((h) => ({
                    key: String(h.hour),
                    label: `${h.hour}h`,
                    value: h.netRevenue,
                    tip: `${h.hour}:00–${h.hour}:59 · ${formatMoney(h.netRevenue)} · ${h.invoiceCount} hóa đơn`,
                  }))}
                />
              )}
            </Card>
          </div>
          <div className="k-bento k-bento--3">
            <Card>
              <CardHead title="Tỷ trọng theo nhóm hàng" note={cap(label)} />
              <Donut
                title="Doanh thu thuần theo nhóm hàng"
                slices={d.byCategory.map((x) => ({
                  label: x.name,
                  value: x.netRevenue,
                  other: x.name === 'Nhóm khác',
                }))}
              />
            </Card>
            <Card>
              <CardHead title="Khách trả bằng" note={cap(label)} />
              <Donut
                title="Tiền khách trả theo hình thức"
                slices={d.payments.slice(0, 6).map((x) => ({
                  label: METHOD_NAMES[x.method] ?? 'Khác',
                  value: x.amount,
                }))}
              />
            </Card>
            <Card>
              <CardHead title="Doanh thu theo thứ" note={cap(label)} />
              <BarChart title="Doanh thu thuần theo thứ trong tuần" bars={byWeekday(d.daily)} />
            </Card>
          </div>
          <div className={d.byBranch.length > 1 ? 'k-bento k-bento--3' : 'k-bento k-bento--even'}>
            {d.byBranch.length > 1 && (
              <Card>
                <CardHead title="Doanh thu theo chi nhánh" note={cap(label)} />
                <HBarList
                  title="Doanh thu thuần theo chi nhánh"
                  bars={[...d.byBranch]
                    .sort((a, b) => toD(b.netRevenue).comparedTo(toD(a.netRevenue)))
                    .slice(0, 10)
                    .map((x) => ({ key: x.branchId, label: x.name, value: x.netRevenue }))}
                />
              </Card>
            )}
            <Card>
              <CardHead title="Top 10 hàng bán chạy" note={cap(label)} />
              <HBarList
                title="Top 10 hàng bán chạy"
                bars={d.topProducts.map((x) => ({
                  key: x.productId,
                  label: `${x.name}`,
                  value: x.netRevenue,
                  sub: `${x.code} · SL ${formatQty(x.qty)}`,
                }))}
              />
            </Card>
            <Card>
              <CardHead title="Top 10 khách mua nhiều nhất" note={cap(label)} />
              <HBarList
                title="Top 10 khách mua nhiều nhất"
                bars={d.topCustomers.map((x) => ({
                  key: x.customerId,
                  label: x.name,
                  value: x.netRevenue,
                  sub: x.code,
                }))}
              />
            </Card>
          </div>
          <div className="k-bento k-bento--one">
            <Card>
              <CardHead title="Cảnh báo" />
              <p data-testid="receivable">
                Tổng nợ phải thu khách: <b>{formatMoney(d.receivable.amount)}</b> (
                {d.receivable.customerCount} khách)
              </p>
              {d.alerts.transferDiscrepancies.length === 0 && d.alerts.overLimitCustomers.length === 0 && (
                <p className="k-muted">Không có cảnh báo.</p>
              )}
              <ul data-testid="alerts">
                {d.alerts.transferDiscrepancies.map((x) => (
                  <li key={x.transferId}>
                    Phiếu chuyển <b>{x.code}</b> ({x.fromBranchName} → {x.toBranchName}) báo lệch
                    {x.note ? `: ${x.note}` : ''}
                  </li>
                ))}
                {d.alerts.overLimitCustomers.map((x) => (
                  <li key={x.customerId}>
                    Khách <b>{x.name}</b> ({x.branchName}) nợ {formatMoney(x.debt)} — vượt hạn mức{' '}
                    {formatMoney(x.debtLimit)}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
