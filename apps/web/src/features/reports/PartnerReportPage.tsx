/**
 * KV-067: Báo cáo khách hàng / nhà cung cấp như KiotViet.
 * - Khách hàng: "Bán hàng" (doanh thu, trả hàng, doanh thu thuần theo từng khách; khách lẻ gộp 1 dòng) và "Công nợ" theo kỳ.
 * - Nhà cung cấp: "Nhập hàng" (giá trị nhập, trả hàng nhập theo từng NCC) và "Công nợ" theo kỳ.
 * Công nợ theo kỳ: nợ đầu kỳ, ghi tăng, ghi giảm, nợ cuối kỳ (đọc sổ công nợ; chứng từ hủy ghi ngược ở ngày hủy).
 */
import { useEffect, useMemo, useState } from 'react'
import { businessDate, toD } from '@kiot/domain-core'
import {
  type Column,
  DataTable,
  type DateRange,
  DateRangePicker,
  ErrorBanner,
  MoneyInput,
  PageHeader,
  Tabs,
  TextField,
  formatMoney,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { useSession } from '../../lib/session'
import { BarChart } from './BarChart'
import { PartnerProductsTable } from './PartnerProductsTable'
import { PartnerGroupSelect, SumCards, matchText, sumOf } from './report-ui'

type Kind = 'customer' | 'supplier'
type View = 'trade' | 'debt' | 'product'

interface DebtRow {
  partnerId: string
  code: string
  name: string
  opening: string
  increase: string
  decrease: string
  closing: string
}
interface SalesRow {
  key: string
  label: string
  invoiceCount: string
  returnCount: string
  goodsTotal: string
  invoiceDiscount: string
  qty: string
  returnQty: string
  revenue: string
  returnValue: string
  netRevenue: string
  cogs?: string
  grossProfit?: string
}
interface PurchaseRow {
  key: string
  label: string
  receiptCount: string
  returnCount: string
  qty: string
  returnQty: string
  purchaseValue?: string
  returnValue?: string
  netValue?: string
}

const money = <T,>(key: keyof T & string, title: string, bold = false): Column<T> => ({
  key,
  title,
  align: 'right',
  width: 130,
  render: (x) => {
    const v = formatMoney(x[key] as string | undefined)
    return bold ? <b>{v}</b> : v
  },
  exportValue: (x) => (x[key] as string | undefined) ?? '',
})
const count = <T,>(key: keyof T & string, title: string): Column<T> => ({
  key,
  title,
  align: 'right',
  width: 90,
  render: (x) => x[key] as string,
  exportValue: (x) => x[key] as string,
})

/** KV-067: 10 đối tác có giá trị thuần lớn nhất (như biểu đồ "Top 10" của báo cáo đối tác). */
export function top10<T extends { key: string; label: string }>(rows: T[], value: (r: T) => string) {
  return [...rows]
    .sort((a, b) => toD(value(b)).cmp(toD(value(a))))
    .slice(0, 10)
    .map((r) => ({
      key: r.key || '-',
      label: r.label.split(' — ').pop()!.slice(0, 14),
      value: value(r),
      tip: r.label,
    }))
}

function useReport<T>(path: string, params: Record<string, string>, deps: unknown[], enabled: boolean) {
  const [d, setD] = useState<T | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let stale = false
    setErr(null)
    setLoading(true)
    void api
      .get<T>(path, params)
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [path, enabled, ...deps])
  return { d, err, loading }
}

export function PartnerReportPage({ kind }: { kind: Kind }) {
  const s = useSession()
  const customer = kind === 'customer'
  const canTrade = s.can(customer ? 'report.customer.sales' : 'report.supplier.purchase')
  const canDebt = s.can(customer ? 'report.customer.debt' : 'report.supplier.debt')
  const [view, setView] = useState<View>(canTrade || !canDebt ? 'trade' : 'debt')
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: `${today.slice(0, 8)}01`, to: today })
  const [q, setQ] = useState('')
  const [groupId, setGroupId] = useState('')
  const [minClosing, setMinClosing] = useState('')
  const [maxClosing, setMaxClosing] = useState('')
  const scope = useBranchScope()
  const params = {
    from: range.from,
    to: range.to,
    ...(scope.param ? { branchIds: scope.param } : {}),
    ...(groupId ? { groupId } : {}),
  }
  const deps = [range.from, range.to, scope.key, s.branchId, groupId]

  const debt = useReport<{ items: DebtRow[] }>(
    '/api/v1/reports/partner-debt',
    { ...params, partnerType: customer ? 'CUSTOMER' : 'SUPPLIER' },
    [...deps, kind],
    view === 'debt',
  )
  const sales = useReport<{ items: SalesRow[]; showCost: boolean }>(
    '/api/v1/reports/customer-sales',
    params,
    deps,
    customer && view === 'trade',
  )
  const purchases = useReport<{ items: PurchaseRow[]; priceHidden?: boolean }>(
    '/api/v1/reports/supplier-purchases',
    params,
    deps,
    !customer && view === 'trade',
  )

  const debtRows = useMemo(
    () =>
      (debt.d?.items ?? []).filter(
        (x) =>
          matchText(`${x.code} ${x.name}`, q) &&
          (!minClosing || !toD(x.closing).lt(toD(minClosing))) &&
          (!maxClosing || !toD(x.closing).gt(toD(maxClosing))),
      ),
    [debt.d, q, minClosing, maxClosing],
  )
  const salesRows = useMemo(() => (sales.d?.items ?? []).filter((x) => matchText(x.label, q)), [sales.d, q])
  const purchaseRows = useMemo(
    () => (purchases.d?.items ?? []).filter((x) => matchText(x.label, q)),
    [purchases.d, q],
  )

  const who = customer ? 'Khách hàng' : 'Nhà cung cấp'
  const debtCols: Column<DebtRow>[] = [
    { key: 'code', title: customer ? 'Mã khách' : 'Mã NCC', width: 110 },
    { key: 'name', title: who },
    money<DebtRow>('opening', 'Nợ đầu kỳ'),
    money<DebtRow>('increase', 'Ghi nợ (tăng)'),
    money<DebtRow>('decrease', 'Ghi có (giảm)'),
    money<DebtRow>('closing', 'Nợ cuối kỳ', true),
  ]
  const salesCols: Column<SalesRow>[] = [
    { key: 'label', title: 'Khách hàng' },
    count<SalesRow>('invoiceCount', 'Số hóa đơn'),
    count<SalesRow>('qty', 'SL mua'),
    money<SalesRow>('goodsTotal', 'Tổng tiền hàng'),
    money<SalesRow>('invoiceDiscount', 'Giảm giá HĐ'),
    money<SalesRow>('revenue', 'Doanh thu'),
    count<SalesRow>('returnQty', 'SL trả'),
    money<SalesRow>('returnValue', 'Giá trị trả'),
    money<SalesRow>('netRevenue', 'Doanh thu thuần', true),
    ...(sales.d?.showCost
      ? [money<SalesRow>('cogs', 'Giá vốn'), money<SalesRow>('grossProfit', 'Lợi nhuận gộp', true)]
      : []),
  ]
  const priced = !purchases.d?.priceHidden
  const purchaseCols: Column<PurchaseRow>[] = [
    { key: 'label', title: 'Nhà cung cấp' },
    count<PurchaseRow>('receiptCount', 'Số phiếu nhập'),
    count<PurchaseRow>('returnCount', 'Số phiếu trả'),
    count<PurchaseRow>('qty', 'SL nhập'),
    count<PurchaseRow>('returnQty', 'SL trả'),
    ...(priced
      ? [
          money<PurchaseRow>('purchaseValue', 'Giá trị nhập'),
          money<PurchaseRow>('returnValue', 'Giá trị trả'),
          money<PurchaseRow>('netValue', 'Giá trị nhập thuần', true),
        ]
      : []),
  ]
  const sumRow = <T,>(rows: T[], keys: (keyof T & string)[], label: keyof T & string) => ({
    [label]: `Tổng (${rows.length})`,
    ...Object.fromEntries(keys.map((k) => [k, formatMoney(sumOf(rows, (r) => r[k] as string | undefined))])),
  })

  const tabs = [
    ...(canTrade ? [{ key: 'trade' as const, label: customer ? 'Bán hàng' : 'Nhập hàng' }] : []),
    ...(canDebt ? [{ key: 'debt' as const, label: 'Công nợ' }] : []),
    ...(canTrade
      ? [{ key: 'product' as const, label: customer ? 'Hàng bán theo khách' : 'Hàng nhập theo NCC' }]
      : []),
  ]
  const cur = view === 'debt' ? debt : customer ? sales : purchases
  return (
    <div className="k-page">
      <PageHeader
        title={`Báo cáo ${who.toLowerCase()}`}
        actions={scope.multi ? <BranchPicker value={scope.ids} onChange={scope.setIds} /> : undefined}
      />
      {tabs.length > 1 && <Tabs<View> value={view} onChange={setView} tabs={tabs} />}
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
        <TextField
          aria-label={`Tìm ${who.toLowerCase()}`}
          placeholder={`Tìm mã, tên ${who.toLowerCase()}`}
          value={q}
          onChange={setQ}
        />
        <PartnerGroupSelect kind={kind} value={groupId} onChange={setGroupId} />
        {view === 'debt' && (
          <>
            <MoneyInput
              aria-label="Nợ cuối kỳ từ"
              placeholder="Nợ cuối kỳ từ"
              value={minClosing}
              onChange={setMinClosing}
            />
            <MoneyInput
              aria-label="Nợ cuối kỳ tới"
              placeholder="Nợ cuối kỳ tới"
              value={maxClosing}
              onChange={setMaxClosing}
            />
          </>
        )}
      </div>
      {view !== 'product' && <ErrorBanner error={cur.err} />}
      {view === 'product' && (
        <PartnerProductsTable dim={kind} by="partner" params={params} deps={deps} partnerQ={q} />
      )}
      {view === 'debt' && (
        <>
          <SumCards
            items={[
              { label: 'Nợ đầu kỳ', value: sumOf(debtRows, (r) => r.opening), tone: 'neutral' },
              { label: 'Ghi nợ (tăng)', value: sumOf(debtRows, (r) => r.increase), tone: 'bad' },
              { label: 'Ghi có (giảm)', value: sumOf(debtRows, (r) => r.decrease), tone: 'good' },
              { label: 'Nợ cuối kỳ', value: sumOf(debtRows, (r) => r.closing), tone: 'primary' },
            ]}
          />
          <DataTable
            id={`partner-debt-${kind}`}
            rows={debtRows}
            rowKey={(x) => x.partnerId}
            loading={debt.loading}
            exportName={customer ? 'cong-no-khach-hang' : 'cong-no-nha-cung-cap'}
            empty="Không có công nợ trong kỳ"
            sums={sumRow(debtRows, ['opening', 'increase', 'decrease', 'closing'], 'name')}
            columns={debtCols}
          />
          <p className="k-muted">
            {customer
              ? 'Ghi nợ: hóa đơn bán nợ, điều chỉnh tăng. Ghi có: khách trả nợ, trả hàng, hủy hóa đơn nợ.'
              : 'Ghi nợ: phiếu nhập chưa trả hết tiền. Ghi có: trả tiền NCC, trả hàng nhập, hủy phiếu nhập.'}{' '}
            Chứng từ hủy ghi ngược ở ngày hủy.
          </p>
        </>
      )}
      {view === 'trade' && customer && (
        <>
          <SumCards
            items={[
              { label: 'Doanh thu', value: sumOf(salesRows, (r) => r.revenue), tone: 'neutral' },
              { label: 'Giá trị trả', value: sumOf(salesRows, (r) => r.returnValue), tone: 'bad' },
              { label: 'Doanh thu thuần', value: sumOf(salesRows, (r) => r.netRevenue), tone: 'primary' },
              ...(sales.d?.showCost
                ? [
                    {
                      label: 'Lợi nhuận gộp',
                      value: sumOf(salesRows, (r) => r.grossProfit),
                      tone: 'good' as const,
                    },
                  ]
                : []),
            ]}
          />
          {salesRows.length > 1 && (
            <BarChart
              title="Top 10 khách mua nhiều nhất (đã trừ trả hàng)"
              bars={top10(salesRows, (r) => r.netRevenue)}
            />
          )}
          <DataTable
            id="customer-sales"
            rows={salesRows}
            rowKey={(x) => x.key || 'khach-le'}
            loading={sales.loading}
            exportName="ban-hang-theo-khach"
            empty="Không có bán hàng trong kỳ"
            sums={{
              ...sumRow(
                salesRows,
                [
                  'goodsTotal',
                  'invoiceDiscount',
                  'revenue',
                  'returnValue',
                  'netRevenue',
                  'cogs',
                  'grossProfit',
                ],
                'label',
              ),
              invoiceCount: sumOf(salesRows, (r) => r.invoiceCount),
              qty: sumOf(salesRows, (r) => r.qty),
              returnQty: sumOf(salesRows, (r) => r.returnQty),
            }}
            columns={salesCols}
          />
        </>
      )}
      {view === 'trade' && !customer && (
        <>
          {priced ? (
            <SumCards
              items={[
                {
                  label: 'Giá trị nhập',
                  value: sumOf(purchaseRows, (r) => r.purchaseValue),
                  tone: 'neutral',
                },
                { label: 'Giá trị trả', value: sumOf(purchaseRows, (r) => r.returnValue), tone: 'bad' },
                { label: 'Nhập thuần', value: sumOf(purchaseRows, (r) => r.netValue), tone: 'primary' },
              ]}
            />
          ) : (
            <p className="k-muted">Bạn không có quyền xem giá nhập — chỉ hiện số phiếu.</p>
          )}
          {priced && purchaseRows.length > 1 && (
            <BarChart
              title="Top 10 nhà cung cấp nhập hàng nhiều nhất (đã trừ trả hàng)"
              bars={top10(purchaseRows, (r) => r.netValue ?? '0')}
            />
          )}
          <DataTable
            id="supplier-purchases"
            rows={purchaseRows}
            rowKey={(x) => x.key || 'khong-ncc'}
            loading={purchases.loading}
            exportName="nhap-hang-theo-ncc"
            empty="Không có nhập hàng trong kỳ"
            sums={{
              ...(priced ? sumRow(purchaseRows, ['purchaseValue', 'returnValue', 'netValue'], 'label') : {}),
              receiptCount: sumOf(purchaseRows, (r) => r.receiptCount),
              returnCount: sumOf(purchaseRows, (r) => r.returnCount),
              qty: sumOf(purchaseRows, (r) => r.qty),
              returnQty: sumOf(purchaseRows, (r) => r.returnQty),
            }}
            columns={purchaseCols}
          />
        </>
      )}
    </div>
  )
}
