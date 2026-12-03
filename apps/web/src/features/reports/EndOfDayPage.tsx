/**
 * Báo cáo cuối ngày (S17): 4 thẻ Tổng hợp / Bán hàng / Hàng hóa / Thu chi của 1 ngày, 1 chi nhánh. Đọc bảng tổng hợp ngày —
 * chứng từ hủy hôm nay ghi âm vào HÔM NAY, ngày gốc giữ nguyên (QĐ-11). Xuất Excel từng bảng, in bản tổng hợp.
 */
import { useEffect, useMemo, useState } from 'react'
import { businessDate } from '@kiot/domain-core'
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorBanner,
  PageHeader,
  Tabs,
  TextField,
  formatDateTime,
  formatMoney,
  formatQty,
  printHtml,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useShop } from '../../lib/print'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { useSession } from '../../lib/session'
import { UserSelect, useBranchUsers } from '../../lib/use-branch-users'
import { SumCards, matchText, sumOf } from './report-ui'
import {
  DOC_NAMES,
  METHOD_NAMES,
  RECALC_NOTE,
  type EodCashRow,
  type EodProductRow,
  type EodSalesRow,
  type EodSummaryDto,
} from './types'

type View = 'summary' | 'sales' | 'products' | 'cash'
const esc = (v: string) =>
  v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const method = (m: string) => METHOD_NAMES[m] ?? m

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr>
      <td>{label}</td>
      <td style={{ textAlign: 'right' }}>{strong ? <b>{value}</b> : value}</td>
    </tr>
  )
}

function summaryRows(x: EodSummaryDto, showCost: boolean): [string, string][] {
  const r: [string, string][] = [
    ['Số hóa đơn', x.sales.invoiceCount],
    ['Doanh thu (trước thuế)', formatMoney(x.sales.revenue)],
    ['Giảm giá', formatMoney(x.sales.discount)],
    ['Thu khác', formatMoney(x.sales.surcharge)],
    ['Trả hàng', `${x.sales.returnCount} phiếu · ${formatMoney(x.sales.returnValue)}`],
    ['Doanh thu thuần', formatMoney(x.sales.netRevenue)],
    ['Chứng từ hủy', x.sales.cancelledCount],
    ['Khách nợ thêm', formatMoney(x.sales.debtIncrease)],
  ]
  if (showCost && x.sales.cogs !== undefined) {
    r.push(['Giá vốn', formatMoney(x.sales.cogs)], ['Lợi nhuận gộp', formatMoney(x.sales.grossProfit)])
  }
  for (const p of x.payments) r.push([`Thu bán hàng — ${method(p.method)}`, formatMoney(p.amount)])
  r.push(
    ['Tổng thu (sổ quỹ)', formatMoney(x.cash.totalIn)],
    ['Tổng chi (sổ quỹ)', formatMoney(x.cash.totalOut)],
    ['Thu − chi', formatMoney(x.cash.net)],
    ['Số mặt hàng bán', x.products.productCount],
    ['SL bán / SL trả', `${formatQty(x.products.qtySold)} / ${formatQty(x.products.qtyReturned)}`],
  )
  return r
}

function SummaryTab({ x, showCost }: { x: EodSummaryDto; showCost: boolean }) {
  const rows = summaryRows(x, showCost)
  const strong = new Set(['Doanh thu thuần', 'Lợi nhuận gộp', 'Thu − chi'])
  return (
    <>
      <SumCards
        items={[
          {
            label: 'Doanh thu thuần',
            value: x.sales.netRevenue,
            tone: 'primary',
            sub: `${x.sales.invoiceCount} hóa đơn`,
          },
          { label: 'Trả hàng', value: x.sales.returnValue, tone: 'bad', sub: `${x.sales.returnCount} phiếu` },
          ...(showCost && x.sales.grossProfit !== undefined
            ? [{ label: 'Lợi nhuận gộp', value: x.sales.grossProfit, tone: 'good' as const }]
            : []),
          { label: 'Thu − chi trong ngày', value: x.cash.net, tone: 'neutral' },
        ]}
      />
      <Card>
        <table className="k-table" data-testid="eod-summary" style={{ maxWidth: 560 }}>
          <tbody>
            {rows.map(([l, v]) => (
              <Line key={l} label={l} value={v} strong={strong.has(l)} />
            ))}
          </tbody>
        </table>
      </Card>
    </>
  )
}

export function EndOfDayPage() {
  const s = useSession()
  const shop = useShop()
  const [date, setDate] = useState(() => businessDate(new Date()))
  const [view, setView] = useState<View>('summary')
  const [userId, setUserId] = useState('')
  const [q, setQ] = useState('')
  const users = useBranchUsers()
  const scope = useBranchScope()
  const [sum, setSum] = useState<EodSummaryDto | null>(null)
  const [sales, setSales] = useState<{ items: EodSalesRow[]; totals: Record<string, string> } | null>(null)
  const [products, setProducts] = useState<{ items: EodProductRow[]; showCost: boolean } | null>(null)
  const [cash, setCash] = useState<{ items: EodCashRow[]; totals: Record<string, string> } | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const showCost = s.can('cost.view')

  useEffect(() => {
    setErr(null)
    setLoading(true)
    const q = {
      date,
      view,
      ...(userId ? { userId } : {}),
      ...(scope.param ? { branchId: scope.param } : {}),
    }
    const p =
      view === 'summary'
        ? api.get<EodSummaryDto>('/api/v1/reports/end-of-day', q).then(setSum)
        : view === 'sales'
          ? api
              .get<{ items: EodSalesRow[]; totals: Record<string, string> }>('/api/v1/reports/end-of-day', q)
              .then(setSales)
          : view === 'products'
            ? api
                .get<{ items: EodProductRow[]; showCost: boolean }>('/api/v1/reports/end-of-day', q)
                .then(setProducts)
            : api
                .get<{ items: EodCashRow[]; totals: Record<string, string> }>('/api/v1/reports/end-of-day', q)
                .then(setCash)
    void p.catch(setErr).finally(() => setLoading(false))
  }, [date, view, userId, scope.key])
  const salesRows = useMemo(
    () => (sales?.items ?? []).filter((x) => matchText(`${x.code} ${x.customerName} ${x.userName ?? ''}`, q)),
    [sales, q],
  )
  const productRows = useMemo(
    () => (products?.items ?? []).filter((x) => matchText(`${x.code} ${x.name}`, q)),
    [products, q],
  )
  const cashRows = useMemo(
    () =>
      (cash?.items ?? []).filter((x) =>
        matchText(`${x.code} ${x.payerPayeeName ?? ''} ${x.sourceDocCode ?? ''} ${x.fundName}`, q),
      ),
    [cash, q],
  )

  const printSummary = () => {
    if (!sum) return
    const rows = summaryRows(sum, showCost)
      .map(([l, v]) => `<tr><td>${esc(l)}</td><td style="text-align:right">${esc(v)}</td></tr>`)
      .join('')
    printHtml(
      `<!doctype html><html><head><meta charset="utf-8"><title>Báo cáo cuối ngày</title>` +
        `<style>body{font:13px sans-serif;margin:12px}table{width:100%;border-collapse:collapse}td{padding:3px 0;border-bottom:1px dotted #999}h2,p{margin:4px 0;text-align:center}</style>` +
        `</head><body><h2>BÁO CÁO CUỐI NGÀY</h2><p>${esc(shop.branchName)}</p>` +
        `<p>Ngày ${esc(date.split('-').reverse().join('/'))}</p><table>${rows}</table>` +
        `<p style="font-size:11px">In lúc ${esc(formatDateTime(new Date().toISOString()))}</p></body></html>`,
    )
  }

  return (
    <div className="k-page">
      <PageHeader
        title="Báo cáo cuối ngày"
        actions={
          <>
            {scope.multi && <BranchPicker value={scope.ids} onChange={scope.setIds} />}
            {view === 'summary' && (
              <Button onClick={printSummary} disabled={!sum}>
                In
              </Button>
            )}
          </>
        }
      />
      <div className="k-filters">
        <input
          type="date"
          className="k-input"
          aria-label="Ngày báo cáo"
          title="Ngày báo cáo"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
        {(view === 'sales' || view === 'cash') && (
          <UserSelect label="Người lập" users={users} value={userId} onChange={setUserId} />
        )}
        {view !== 'summary' && (
          <TextField
            aria-label="Tìm"
            placeholder={
              view === 'products'
                ? 'Tìm mã, tên hàng'
                : view === 'sales'
                  ? 'Tìm mã phiếu, khách'
                  : 'Tìm mã phiếu, người nộp / nhận'
            }
            value={q}
            onChange={setQ}
          />
        )}
      </div>
      <Tabs<View>
        value={view}
        onChange={setView}
        tabs={[
          { key: 'summary', label: 'Tổng hợp' },
          { key: 'sales', label: 'Bán hàng' },
          { key: 'products', label: 'Hàng hóa' },
          { key: 'cash', label: 'Thu chi' },
        ]}
      />
      <ErrorBanner error={err} />
      {showCost && sum?.costRecalculating && (
        <div className="k-alert k-alert--info" data-testid="recalc-banner">
          {RECALC_NOTE}
        </div>
      )}
      {view === 'summary' && sum && <SummaryTab x={sum} showCost={showCost} />}
      {view === 'sales' && (
        <DataTable
          id="eod-sales"
          rows={salesRows}
          sums={{
            at: 'Tổng',
            code: `${salesRows.length} chứng từ`,
            revenue: formatMoney(sumOf(salesRows, (x) => x.revenue)),
            returnValue: formatMoney(sumOf(salesRows, (x) => x.returnValue)),
            netRevenue: formatMoney(sumOf(salesRows, (x) => x.netRevenue)),
          }}
          loading={loading}
          rowKey={(x) => `${x.docId}-${x.kind}`}
          exportName={`cuoi-ngay-ban-hang-${date}`}
          columns={[
            { key: 'at', title: 'Giờ', width: 140, render: (x) => formatDateTime(x.at) },
            { key: 'code', title: 'Mã', width: 150 },
            {
              key: 'kind',
              title: 'Loại',
              width: 150,
              render: (x) => (
                <>
                  {DOC_NAMES[x.docType] ?? x.docType}{' '}
                  {x.kind === 'CANCEL' && <Badge tone="danger">Hủy</Badge>}
                </>
              ),
              exportValue: (x) =>
                `${DOC_NAMES[x.docType] ?? x.docType}${x.kind === 'CANCEL' ? ' (hủy)' : ''}`,
            },
            { key: 'customerName', title: 'Khách' },
            { key: 'userName', title: 'Người lập', width: 130 },
            {
              key: 'revenue',
              title: 'Doanh thu',
              align: 'right',
              width: 120,
              render: (x) => formatMoney(x.revenue),
            },
            {
              key: 'returnValue',
              title: 'Trả hàng',
              align: 'right',
              width: 110,
              render: (x) => formatMoney(x.returnValue),
            },
            {
              key: 'netRevenue',
              title: 'DT thuần',
              align: 'right',
              width: 120,
              render: (x) => formatMoney(x.netRevenue),
            },
          ]}
          toolbar={
            sales ? (
              <span data-testid="eod-sales-total">
                Doanh thu thuần: <b>{formatMoney(sales.totals.netRevenue)}</b>
              </span>
            ) : undefined
          }
        />
      )}
      {view === 'products' && (
        <DataTable
          id="eod-products"
          rows={productRows}
          sums={{
            code: 'Tổng',
            name: `${productRows.length} mặt hàng`,
            qtySold: formatQty(sumOf(productRows, (x) => x.qtySold)),
            qtyReturned: formatQty(sumOf(productRows, (x) => x.qtyReturned)),
            netRevenue: formatMoney(sumOf(productRows, (x) => x.netRevenue)),
            ...(products?.showCost
              ? {
                  cogs: formatMoney(sumOf(productRows, (x) => x.cogs)),
                  grossProfit: formatMoney(sumOf(productRows, (x) => x.grossProfit)),
                }
              : {}),
          }}
          loading={loading}
          rowKey={(x) => x.productId}
          exportName={`cuoi-ngay-hang-hoa-${date}`}
          columns={[
            { key: 'code', title: 'Mã', width: 110 },
            { key: 'name', title: 'Tên hàng' },
            { key: 'unitName', title: 'ĐVT', width: 70 },
            {
              key: 'qtySold',
              title: 'SL bán',
              align: 'right',
              width: 90,
              render: (x) => formatQty(x.qtySold),
            },
            {
              key: 'qtyReturned',
              title: 'SL trả',
              align: 'right',
              width: 90,
              render: (x) => formatQty(x.qtyReturned),
            },
            {
              key: 'netRevenue',
              title: 'DT thuần',
              align: 'right',
              width: 120,
              render: (x) => formatMoney(x.netRevenue),
            },
            ...(products?.showCost
              ? [
                  {
                    key: 'cogs',
                    title: 'Giá vốn',
                    align: 'right' as const,
                    width: 120,
                    render: (x: EodProductRow) => formatMoney(x.cogs),
                  },
                  {
                    key: 'grossProfit',
                    title: 'Lợi nhuận gộp',
                    align: 'right' as const,
                    width: 120,
                    render: (x: EodProductRow) => formatMoney(x.grossProfit),
                  },
                ]
              : []),
          ]}
        />
      )}
      {view === 'cash' && (
        <DataTable
          id="eod-cash"
          rows={cashRows}
          loading={loading}
          rowKey={(x) => x.id}
          exportName={`cuoi-ngay-thu-chi-${date}`}
          columns={[
            { key: 'txnTime', title: 'Giờ', width: 140, render: (x) => formatDateTime(x.txnTime) },
            { key: 'code', title: 'Mã phiếu', width: 150 },
            {
              key: 'direction',
              title: 'Thu/Chi',
              width: 110,
              render: (x) => (
                <>
                  {x.direction === 'IN' ? 'Thu' : 'Chi'} {x.isReversal && <Badge tone="danger">Hủy</Badge>}
                </>
              ),
              exportValue: (x) => `${x.direction === 'IN' ? 'Thu' : 'Chi'}${x.isReversal ? ' (hủy)' : ''}`,
            },
            { key: 'method', title: 'Hình thức', width: 120, render: (x) => method(x.method) },
            { key: 'fundName', title: 'Quỹ', width: 120 },
            { key: 'payerPayeeName', title: 'Người nộp / nhận' },
            { key: 'sourceDocCode', title: 'Chứng từ gốc', width: 140 },
            {
              key: 'amount',
              title: 'Số tiền',
              align: 'right',
              width: 120,
              render: (x) => formatMoney(x.amount),
            },
          ]}
          toolbar={
            cash ? (
              <span data-testid="eod-cash-total">
                Thu {formatMoney(cash.totals.in)} · Chi {formatMoney(cash.totals.out)} · Còn{' '}
                <b>{formatMoney(cash.totals.net)}</b>
              </span>
            ) : undefined
          }
        />
      )}
    </div>
  )
}
