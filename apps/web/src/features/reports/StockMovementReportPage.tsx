/**
 * Gói 6: báo cáo hàng hóa — xuất nhập tồn theo kỳ (theo hàng, đơn vị cơ bản): tồn đầu, nhập, xuất, tồn cuối; chi tiết theo loại
 * chứng từ (nhập mua, bán, khách trả, chuyển, kiểm kho, xuất hủy…). Giá trị chỉ hiện khi có quyền xem giá vốn.
 * KV-066: thêm 2 "mối quan tâm" như KiotViet — Giá trị kho theo nhóm hàng, Xuất hủy (SL + giá trị hủy theo hàng).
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
import { useSession } from '../../lib/session'
import { PartnerProductsTable } from './PartnerProductsTable'
import { CategorySelect, SumCards, sumOf, useDebounced } from './report-ui'

interface Row {
  productId: string
  code: string
  name: string
  unitName: string
  categoryName?: string | null
  openingQty: string
  inQty: string
  outQty: string
  closingQty: string
  byType: Record<string, string>
  byTypeValue?: Record<string, string>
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
type View = 'movement' | 'category' | 'disposal' | 'customer' | 'staff' | 'supplier'
const PARTNER_VIEWS: View[] = ['customer', 'staff', 'supplier']

interface CategoryRow {
  name: string
  productCount: string
  closingQty: string
  closingValue?: string
}
interface DisposalRow {
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  value?: string
}

/** KV-066: giá trị kho (tồn cuối kỳ) gộp theo nhóm hàng. */
function byCategory(rows: Row[], cost: boolean): CategoryRow[] {
  const m = new Map<string, { n: number; q: ReturnType<typeof toD>; v: ReturnType<typeof toD> }>()
  for (const x of rows) {
    const k = x.categoryName ?? 'Chưa có nhóm'
    const cur = m.get(k) ?? { n: 0, q: toD(0), v: toD(0) }
    cur.n += 1
    cur.q = cur.q.plus(toD(x.closingQty))
    cur.v = cur.v.plus(toD(x.closingValue ?? '0'))
    m.set(k, cur)
  }
  return [...m.entries()]
    .map(([name, x]) => ({
      name,
      productCount: String(x.n),
      closingQty: x.q.toString(),
      ...(cost ? { closingValue: x.v.toString() } : {}),
    }))
    .sort((a, b) => (cost ? toD(b.closingValue!).cmp(toD(a.closingValue!)) : a.name.localeCompare(b.name)))
}

/** KV-066: hàng xuất hủy trong kỳ (phiếu hủy bị hủy ghi ngược ở ngày hủy). */
function disposals(rows: Row[], cost: boolean): DisposalRow[] {
  return rows
    .filter((x) => x.byType.XH && !toD(x.byType.XH).isZero())
    .map((x) => ({
      productId: x.productId,
      code: x.code,
      name: x.name,
      unitName: x.unitName,
      qty: toD(x.byType.XH!).negated().toString(),
      ...(cost
        ? {
            value: toD(x.byTypeValue?.XH ?? '0')
              .negated()
              .toString(),
          }
        : {}),
    }))
}

export function StockMovementReportPage() {
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const scope = useBranchScope()
  const [q, setQ] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [moved, setMoved] = useState<Moved>('')
  const [view, setView] = useState<View>('movement')
  const s = useSession()
  const byPartner = PARTNER_VIEWS.includes(view)
  const dq = useDebounced(q.trim())
  const [d, setD] = useState<Dto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (byPartner) return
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
  }, [range.from, range.to, scope.key, q, categoryId, byPartner])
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
        title={
          {
            movement: 'Xuất nhập tồn',
            category: 'Giá trị kho',
            disposal: 'Báo cáo xuất hủy',
            customer: 'Khách theo hàng bán',
            staff: 'Nhân viên theo hàng bán',
            supplier: 'Nhà cung cấp theo hàng nhập',
          }[view]
        }
        actions={scope.multi ? <BranchPicker value={scope.ids} onChange={scope.setIds} /> : undefined}
      />
      <div className="k-filters">
        <select
          className="k-select"
          aria-label="Mối quan tâm"
          value={view}
          onChange={(e) => setView(e.target.value as View)}
        >
          <option value="movement">Xuất nhập tồn</option>
          <option value="category">Giá trị kho theo nhóm hàng</option>
          <option value="disposal">Xuất hủy</option>
          {s.can('report.customer.sales') && <option value="customer">Khách theo hàng bán</option>}
          {s.can('report.sales.staff') && <option value="staff">Nhân viên theo hàng bán</option>}
          {s.can('report.supplier.purchase') && <option value="supplier">NCC theo hàng nhập</option>}
        </select>
        <DateRangePicker value={range} onChange={setRange} />
        <TextField aria-label="Tìm hàng" placeholder="Tìm mã, tên hàng, mã vạch" value={q} onChange={setQ} />
        <CategorySelect value={categoryId} onChange={setCategoryId} />
        {view === 'movement' && (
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
        )}
      </div>
      {!byPartner && <ErrorBanner error={err} />}
      {(view === 'customer' || view === 'staff' || view === 'supplier') && (
        <PartnerProductsTable
          dim={view}
          by="product"
          params={{
            from: range.from,
            to: range.to,
            ...(scope.param ? { branchIds: scope.param } : {}),
            ...(dq ? { q: dq } : {}),
            ...(categoryId ? { categoryId } : {}),
          }}
          deps={[range.from, range.to, scope.key, dq, categoryId, s.branchId]}
        />
      )}
      {view === 'movement' && (
        <>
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
                      {
                        label: 'Tồn đầu (SL)',
                        value: formatQty(tq('openingQty')),
                        raw: true,
                        tone: 'neutral',
                      },
                      { label: 'Nhập (SL)', value: formatQty(tq('inQty')), raw: true, tone: 'good' },
                      { label: 'Xuất (SL)', value: formatQty(tq('outQty')), raw: true, tone: 'bad' },
                      {
                        label: 'Tồn cuối (SL)',
                        value: formatQty(tq('closingQty')),
                        raw: true,
                        tone: 'primary',
                      },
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
        </>
      )}
      {view === 'category' && (
        <CategoryTable
          rows={byCategory(d?.items ?? [], !!d?.showCost)}
          cost={!!d?.showCost}
          loading={loading}
        />
      )}
      {view === 'disposal' && (
        <DisposalTable
          rows={disposals(d?.items ?? [], !!d?.showCost)}
          cost={!!d?.showCost}
          loading={loading}
        />
      )}
      <p className="k-muted">
        Số lượng theo đơn vị cơ bản. Chứng từ bị hủy ghi ngược ở ngày hủy. Bấm "Chọn cột" để xem chi tiết theo
        loại chứng từ.
      </p>
    </div>
  )
}

function CategoryTable({ rows, cost, loading }: { rows: CategoryRow[]; cost: boolean; loading: boolean }) {
  const sum = (k: keyof CategoryRow) => sumOf(rows, (x) => x[k] as string | undefined)
  return (
    <>
      <SumCards
        items={[
          { label: 'Số nhóm hàng', value: String(rows.length), raw: true, tone: 'neutral' },
          { label: 'Tồn cuối (SL)', value: formatQty(sum('closingQty')), raw: true, tone: 'neutral' },
          ...(cost ? [{ label: 'Giá trị kho', value: sum('closingValue'), tone: 'primary' as const }] : []),
        ]}
      />
      <DataTable
        id="stock-value-category"
        rows={rows}
        rowKey={(x) => x.name}
        loading={loading}
        exportName="gia-tri-kho-theo-nhom"
        empty="Không có hàng tồn"
        sums={{
          name: `Tổng (${rows.length} nhóm)`,
          productCount: sum('productCount'),
          closingQty: formatQty(sum('closingQty')),
          ...(cost ? { closingValue: formatMoney(sum('closingValue')) } : {}),
        }}
        columns={[
          { key: 'name', title: 'Nhóm hàng' },
          { key: 'productCount', title: 'Số mặt hàng', align: 'right', width: 110 },
          {
            key: 'closingQty',
            title: 'Tồn cuối kỳ',
            align: 'right',
            width: 120,
            render: (x) => formatQty(x.closingQty),
          },
          ...(cost
            ? [
                {
                  key: 'closingValue',
                  title: 'Giá trị kho',
                  align: 'right' as const,
                  width: 140,
                  render: (x: CategoryRow) => <b>{formatMoney(x.closingValue)}</b>,
                  exportValue: (x: CategoryRow) => x.closingValue ?? '',
                },
              ]
            : []),
        ]}
      />
    </>
  )
}

function DisposalTable({ rows, cost, loading }: { rows: DisposalRow[]; cost: boolean; loading: boolean }) {
  const sum = (k: keyof DisposalRow) => sumOf(rows, (x) => x[k] as string | undefined)
  return (
    <>
      <SumCards
        items={[
          { label: 'Số mặt hàng hủy', value: String(rows.length), raw: true, tone: 'neutral' },
          { label: 'SL hủy', value: formatQty(sum('qty')), raw: true, tone: 'bad' },
          ...(cost ? [{ label: 'Giá trị hủy', value: sum('value'), tone: 'bad' as const }] : []),
        ]}
      />
      <DataTable
        id="disposal-report"
        rows={rows}
        rowKey={(x) => x.productId}
        loading={loading}
        exportName="xuat-huy"
        empty="Không có hàng xuất hủy trong kỳ"
        sums={{
          code: 'Tổng',
          name: `${rows.length} mặt hàng`,
          qty: formatQty(sum('qty')),
          ...(cost ? { value: formatMoney(sum('value')) } : {}),
        }}
        columns={[
          { key: 'code', title: 'Mã hàng', width: 110 },
          { key: 'name', title: 'Tên hàng' },
          { key: 'unitName', title: 'ĐVT', width: 70 },
          { key: 'qty', title: 'SL hủy', align: 'right', width: 100, render: (x) => formatQty(x.qty) },
          ...(cost
            ? [
                {
                  key: 'value',
                  title: 'Giá trị hủy (giá vốn)',
                  align: 'right' as const,
                  width: 150,
                  render: (x: DisposalRow) => formatMoney(x.value),
                  exportValue: (x: DisposalRow) => x.value ?? '',
                },
              ]
            : []),
        ]}
      />
    </>
  )
}
