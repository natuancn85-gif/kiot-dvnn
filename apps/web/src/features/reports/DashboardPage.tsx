/**
 * Trang Tổng quan (S17): doanh thu thuần hôm nay so với hôm qua, lũy kế tháng, theo giờ, theo ngày, top hàng bán chạy,
 * cảnh báo (chuyển hàng báo lệch, khách vượt hạn mức nợ). Giá vốn / lợi nhuận chỉ hiện khi có quyền xem giá vốn.
 */
import { useEffect, useState } from 'react'
import { toD } from '@kiot/domain-core'
import { Card, DataTable, ErrorBanner, PageHeader, formatMoney, formatQty } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { BarChart } from './BarChart'
import { type DashboardDto, type PeriodSummary, RECALC_NOTE } from './types'

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="k-stat">
      <div className="k-stat__label">{label}</div>
      <div className="k-stat__value">{value}</div>
      {sub && <div className="k-stat__sub">{sub}</div>}
    </div>
  )
}

/** "+12% so với hôm qua" (hôm qua = 0 → không so). */
function compare(now: string, before: string): string {
  const b = toD(before)
  if (b.isZero()) return 'Hôm qua: 0'
  const pct = toD(now).minus(b).div(b.abs()).times(100).toDecimalPlaces(0)
  return `${pct.isNegative() ? '' : '+'}${pct.toString()}% so với hôm qua`
}

function Kpis({ d, showCost }: { d: DashboardDto; showCost: boolean }) {
  const t: PeriodSummary = d.today
  return (
    <div className="k-stats k-stats--bento" data-testid="kpis">
      <Stat
        label="Doanh thu thuần hôm nay"
        value={formatMoney(t.netRevenue)}
        sub={compare(t.netRevenue, d.yesterday.netRevenue)}
      />
      <Stat label="Số hóa đơn" value={t.invoiceCount} sub={`Hôm qua: ${d.yesterday.invoiceCount}`} />
      <Stat label="Trả hàng" value={formatMoney(t.returnValue)} sub={`${t.returnCount} phiếu`} />
      <Stat label="Chứng từ hủy hôm nay" value={t.cancelledCount} />
      <Stat
        label="Doanh thu thuần tháng này"
        value={formatMoney(d.month.netRevenue)}
        sub={`${d.month.invoiceCount} hóa đơn`}
      />
      {showCost && t.grossProfit !== undefined && (
        <Stat
          label="Lợi nhuận gộp hôm nay"
          value={formatMoney(t.grossProfit)}
          sub={`Tháng: ${formatMoney(d.month.grossProfit)}`}
        />
      )}
    </div>
  )
}

export function DashboardPage() {
  const s = useSession()
  const [scope, setScope] = useState<'' | 'all'>('')
  const [d, setD] = useState<DashboardDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const multi = (s.me?.branches.length ?? 0) > 1
  const allowed = s.can('report.dashboard.view')
  useEffect(() => {
    if (!allowed) return
    setErr(null)
    void api.get<DashboardDto>('/api/v1/reports/dashboard', { branchIds: scope }).then(setD).catch(setErr)
  }, [scope, s.branchId, allowed])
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
      <PageHeader
        title="Tổng quan"
        actions={
          multi ? (
            <select
              className="k-select"
              aria-label="Phạm vi"
              value={scope}
              onChange={(e) => setScope(e.target.value as '' | 'all')}
            >
              <option value="">Chi nhánh đang làm</option>
              <option value="all">Toàn chuỗi (các chi nhánh được xem)</option>
            </select>
          ) : undefined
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
          <Kpis d={d} showCost={d.showCost} />
          <div className="k-bento">
            <Card>
              <h3>Doanh thu thuần theo giờ — hôm nay</h3>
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
            </Card>
            <Card>
              <h3>Doanh thu thuần theo ngày — tháng này</h3>
              <BarChart
                title="Doanh thu thuần theo ngày"
                labelEvery={5}
                bars={d.daily.map((x) => ({
                  key: x.date,
                  label: x.date.slice(8),
                  value: x.netRevenue,
                  tip: `${x.date.slice(8)}/${x.date.slice(5, 7)} · ${formatMoney(x.netRevenue)}`,
                }))}
              />
            </Card>
          </div>
          <div className="k-bento k-bento--flip">
            <Card>
              <h3>Top 10 hàng bán chạy tháng này</h3>
              <DataTable
                id="dash-top"
                rows={d.topProducts}
                rowKey={(x) => x.productId}
                columns={[
                  { key: 'code', title: 'Mã', width: 100 },
                  { key: 'name', title: 'Tên hàng' },
                  { key: 'qty', title: 'SL', align: 'right', width: 80, render: (x) => formatQty(x.qty) },
                  {
                    key: 'netRevenue',
                    title: 'Doanh thu thuần',
                    align: 'right',
                    width: 130,
                    render: (x) => formatMoney(x.netRevenue),
                  },
                ]}
              />
            </Card>
            <Card>
              <h3>Top 10 khách mua nhiều nhất tháng này</h3>
              <DataTable
                id="dash-top-customers"
                rows={d.topCustomers}
                rowKey={(x) => x.customerId}
                empty="Chưa có khách mua trong tháng"
                columns={[
                  { key: 'code', title: 'Mã', width: 100 },
                  { key: 'name', title: 'Khách hàng' },
                  {
                    key: 'netRevenue',
                    title: 'Doanh thu thuần',
                    align: 'right',
                    width: 130,
                    render: (x) => formatMoney(x.netRevenue),
                  },
                ]}
              />
            </Card>
          </div>
          <div className="k-bento">
            <Card>
              <h3>Cảnh báo</h3>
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
