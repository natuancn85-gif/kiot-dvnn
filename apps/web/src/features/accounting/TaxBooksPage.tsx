/**
 * Sổ sách kế toán hộ kinh doanh (CR-037, Thông tư 152/2025/TT-BTC) — tự lên từ dữ liệu bán hàng, nhập hàng, sổ quỹ của chi nhánh
 * đang làm việc. Chọn sổ → kỳ → xem, xuất Excel, in. Sổ có giá vốn (S2c, S2d) cần quyền xem giá vốn.
 */
import { useEffect, useState } from 'react'
import { businessDate } from '@kiot/domain-core'
import {
  Button,
  type Column,
  DataTable,
  type DateRange,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { SumCards } from '../reports/report-ui'
import type { TaxProfile } from './types'
import './accounting.css'

type Book = 'S1a' | 'S2a' | 'S2b' | 'S2c' | 'S2d' | 'S2e'
const BOOKS: { code: Book; title: string; who: string }[] = [
  {
    code: 'S1a',
    title: 'Sổ doanh thu bán hàng',
    who: 'Hộ có doanh thu năm từ 500 triệu trở xuống (không nộp thuế).',
  },
  {
    code: 'S2a',
    title: 'Sổ doanh thu theo ngành',
    who: 'Hộ nộp thuế GTGT và TNCN theo tỷ lệ % trên doanh thu.',
  },
  { code: 'S2b', title: 'Sổ doanh thu theo ngành', who: 'Hộ nộp GTGT theo tỷ lệ %, TNCN theo lợi nhuận.' },
  {
    code: 'S2c',
    title: 'Sổ chi tiết doanh thu, chi phí',
    who: 'Hộ nộp TNCN theo lợi nhuận (doanh thu − chi phí).',
  },
  {
    code: 'S2d',
    title: 'Sổ nhập – xuất – tồn hàng hóa',
    who: 'Hộ nộp theo lợi nhuận: theo dõi hàng hóa, giá trị tồn.',
  },
  { code: 'S2e', title: 'Sổ chi tiết tiền', who: 'Tiền mặt và tiền gửi ngân hàng / ví: thu, chi, tồn.' },
]

interface Row {
  date: string
  description: string
  amount: string
  code?: string | null
}
const dayCol: Column<Row> = {
  key: 'date',
  title: 'Ngày',
  width: 110,
  render: (r) => formatDate(r.date),
  exportValue: (r) => r.date,
}
const descCol: Column<Row> = { key: 'description', title: 'Diễn giải' }
const amtCol = (title = 'Số tiền'): Column<Row> => ({
  key: 'amount',
  title,
  align: 'right',
  width: 150,
  render: (r) => formatMoney(r.amount),
  exportValue: (r) => r.amount,
})
const pct = (v: string) => `${v.replace('.', ',')}%`

export function TaxBooksPage() {
  const today = businessDate(new Date())
  const [book, setBook] = useState<Book>('S2a')
  const [range, setRange] = useState<DateRange>({ from: `${today.slice(0, 4)}-01-01`, to: today })
  const [prof, setProf] = useState<TaxProfile | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mỗi sổ một dạng, hiển thị theo `book`
  const [data, setD] = useState<any>(null)
  // Dữ liệu của sổ khác (đang tải sổ mới) thì chưa hiện — mỗi sổ một dạng.
  const d = data?.book === book ? data : null
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    void api
      .get<TaxProfile>('/api/v1/accounting/tax-profile')
      .then((p) => {
        setProf(p)
        setBook(p.hkdMethod === 'PROFIT' ? 'S2c' : 'S2a')
      })
      .catch(setErr)
  }, [])
  useEffect(() => {
    let stale = false
    setErr(null)
    setLoading(true)
    setD(null)
    void api
      .get(`/api/v1/accounting/books/${book}`, { from: range.from, to: range.to })
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [book, range.from, range.to])

  const suggested = (b: Book) =>
    prof?.hkdMethod === 'PROFIT' ? ['S2b', 'S2c', 'S2d', 'S2e'].includes(b) : ['S1a', 'S2a'].includes(b)
  const file = `so-${book.toLowerCase()}-${range.from}-${range.to}`

  return (
    <div className="k-page">
      <PageHeader
        title="Sổ sách kế toán"
        actions={
          <Button onClick={() => window.print()} disabled={!d}>
            In sổ
          </Button>
        }
      />
      <div className="k-acc-bento" role="group" aria-label="Chọn sổ">
        {BOOKS.map((b) => (
          <button
            key={b.code}
            type="button"
            className="k-acc-card"
            aria-pressed={book === b.code}
            onClick={() => setBook(b.code)}
          >
            <span className="k-acc-card__code">
              {b.code}-HKD{suggested(b.code) ? ' · phù hợp với cách tính thuế đang chọn' : ''}
            </span>
            <span className="k-acc-card__title">{b.title}</span>
            <span className="k-acc-card__sub">{b.who}</span>
          </button>
        ))}
      </div>
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={err} />
      {d && (
        <>
          <h2 className="k-acc-section">{d.title}</h2>
          <div className="k-acc-head">
            <span>
              Hộ, cá nhân kinh doanh: <b>{d.taxpayer.name}</b>
            </span>
            <span>
              Mã số thuế: <b>{d.taxpayer.taxCode ?? 'chưa khai'}</b>
            </span>
            <span>
              Địa điểm kinh doanh: <b>{d.taxpayer.address ?? d.taxpayer.branchName}</b>
            </span>
            <span>
              Kỳ: <b>{formatDate(d.from)}</b> – <b>{formatDate(d.to)}</b>
            </span>
          </div>
        </>
      )}
      {loading && <p className="k-muted">Đang tải sổ…</p>}
      {d && book === 'S1a' && (
        <DataTable
          id="book-s1a"
          rows={d.rows as Row[]}
          rowKey={(r) => r.date}
          columns={[dayCol, descCol, amtCol('Doanh thu')]}
          exportName={file}
          sums={{ date: 'Tổng cộng', amount: formatMoney(d.total) }}
          empty="Không có doanh thu trong kỳ"
        />
      )}
      {d && (book === 'S2a' || book === 'S2b') && <RevenueByGroup d={d} book={book} file={file} />}
      {d && book === 'S2c' && <IncomeExpense d={d} file={file} />}
      {d && book === 'S2d' && <Inventory d={d} file={file} />}
      {d && book === 'S2e' && <Cash d={d} file={file} />}
      {prof?.isDefault && (
        <p className="k-muted">
          Chưa khai thông tin người nộp thuế — vào Thuế & Kế toán › Thiết lập thuế để điền tên, mã số thuế,
          cách tính thuế.
        </p>
      )}
    </div>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function RevenueByGroup({ d, book, file }: { d: any; book: 'S2a' | 'S2b'; file: string }) {
  if (!d.groups.length) return <p className="k-muted">Không có doanh thu trong kỳ</p>
  return (
    <>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      {d.groups.map((g: any) => (
        <section key={g.group}>
          <h3 className="k-acc-section">
            {g.label} — GTGT {pct(g.vatRate)}
            {book === 'S2a' ? ` · TNCN ${pct(g.pitRate)}` : ''}
          </h3>
          <DataTable
            id={`book-${book}`}
            rows={g.rows as Row[]}
            rowKey={(r) => r.date}
            columns={[dayCol, descCol, amtCol('Doanh thu')]}
            exportName={`${file}-${g.group.toLowerCase()}`}
            sums={{ date: 'Tổng cộng', amount: formatMoney(g.revenue) }}
          />
          <table className="k-table k-table--plain" style={{ maxWidth: 520, marginTop: 8 }}>
            <tbody>
              <tr>
                <td>Thuế GTGT ({pct(g.vatRate)} × doanh thu)</td>
                <td className="k-num">{formatMoney(g.vat)}</td>
              </tr>
              {book === 'S2a' && (
                <tr>
                  <td>Thuế TNCN ({pct(g.pitRate)} × doanh thu)</td>
                  <td className="k-num">{formatMoney(g.pit)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      ))}
      <p className="k-muted">{d.note}</p>
    </>
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function IncomeExpense({ d, file }: { d: any; file: string }) {
  return (
    <>
      <SumCards
        items={[
          { label: 'Doanh thu', value: d.revenue, tone: 'primary' },
          { label: 'Chi phí hợp lý', value: d.expenses, tone: 'bad' },
          { label: 'Thu nhập tính thuế', value: d.income, tone: 'good' },
          { label: `Thuế TNCN (${pct(d.pitRate)})`, value: d.pit, tone: 'neutral' },
        ]}
      />
      <h3 className="k-acc-section">1. Doanh thu bán hàng hóa, dịch vụ</h3>
      <DataTable
        id="book-s2c-rev"
        rows={d.revenueRows as Row[]}
        rowKey={(r) => r.date}
        columns={[dayCol, descCol, amtCol()]}
        exportName={`${file}-doanh-thu`}
        sums={{ date: 'Tổng cộng', amount: formatMoney(d.revenue) }}
      />
      <h3 className="k-acc-section">2. Chi phí hợp lý</h3>
      <DataTable
        id="book-s2c-exp"
        rows={d.expenseRows as Row[]}
        rowKey={(r) => `${r.date}${r.code ?? ''}${r.description}`}
        columns={[
          dayCol,
          { key: 'code', title: 'Số chứng từ', width: 130, render: (r) => r.code ?? '' },
          descCol,
          amtCol(),
        ]}
        exportName={`${file}-chi-phi`}
        sums={{ date: 'Tổng cộng', amount: formatMoney(d.expenses) }}
      />
      <p className="k-muted">{d.note}</p>
    </>
  )
}

interface InvRow {
  productId: string
  code: string
  name: string
  unitName: string
  openingQty: string
  openingValue: string
  inQty: string
  inValue: string
  outQty: string
  outValue: string
  closingQty: string
  closingValue: string
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Inventory({ d, file }: { d: any; file: string }) {
  const q = (key: keyof InvRow, title: string): Column<InvRow> => ({
    key,
    title,
    align: 'right',
    width: 90,
    render: (r) => formatQty(r[key]),
  })
  const m = (key: keyof InvRow, title: string): Column<InvRow> => ({
    key,
    title,
    align: 'right',
    width: 120,
    render: (r) => formatMoney(r[key]),
  })
  return (
    <DataTable
      id="book-s2d"
      rows={d.items as InvRow[]}
      rowKey={(r) => r.productId}
      exportName={file}
      columns={[
        { key: 'code', title: 'Mã hàng', width: 110 },
        { key: 'name', title: 'Tên hàng hóa' },
        { key: 'unitName', title: 'ĐVT', width: 70 },
        q('openingQty', 'Tồn đầu'),
        m('openingValue', 'Giá trị đầu'),
        q('inQty', 'SL nhập'),
        m('inValue', 'Giá trị nhập'),
        q('outQty', 'SL xuất'),
        m('outValue', 'Giá trị xuất'),
        q('closingQty', 'Tồn cuối'),
        m('closingValue', 'Giá trị cuối'),
      ]}
      empty="Không có hàng phát sinh trong kỳ"
    />
  )
}

interface CashLine {
  date: string
  txnTime: string
  code: string
  direction: 'IN' | 'OUT'
  amount: string
  typeName: string
  partnerName: string | null
  fundName: string
  note: string | null
  reversal: boolean
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Cash({ d, file }: { d: any; file: string }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const part = (title: string, x: any, id: string) => (
    <section>
      <h3 className="k-acc-section">{title}</h3>
      <SumCards
        items={[
          { label: 'Tồn đầu kỳ', value: x.opening, tone: 'neutral' },
          { label: 'Thu / gửi vào', value: x.totalIn, tone: 'good' },
          { label: 'Chi / rút ra', value: x.totalOut, tone: 'bad' },
          { label: 'Tồn cuối kỳ', value: x.closing, tone: 'primary' },
        ]}
      />
      <DataTable
        id={`book-s2e-${id}`}
        rows={x.lines as CashLine[]}
        rowKey={(r) => r.code + r.txnTime}
        exportName={`${file}-${id}`}
        columns={[
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (r) => formatDateTime(r.txnTime),
            exportValue: (r) => r.txnTime,
          },
          { key: 'code', title: 'Số chứng từ', width: 130 },
          {
            key: 'typeName',
            title: 'Diễn giải',
            render: (r) =>
              [r.reversal ? 'Hủy phiếu' : null, r.typeName, r.partnerName, r.note]
                .filter(Boolean)
                .join(' — '),
          },
          { key: 'fundName', title: 'Quỹ / tài khoản', width: 160 },
          {
            key: 'in',
            title: 'Thu',
            align: 'right',
            width: 130,
            render: (r) => (r.direction === 'IN' ? formatMoney(r.amount) : ''),
            exportValue: (r) => (r.direction === 'IN' ? r.amount : ''),
          },
          {
            key: 'out',
            title: 'Chi',
            align: 'right',
            width: 130,
            render: (r) => (r.direction === 'OUT' ? formatMoney(r.amount) : ''),
            exportValue: (r) => (r.direction === 'OUT' ? r.amount : ''),
          },
        ]}
        sums={{ txnTime: 'Tổng cộng', in: formatMoney(x.totalIn), out: formatMoney(x.totalOut) }}
        empty="Không có phát sinh"
      />
    </section>
  )
  return (
    <>
      {part('Tiền mặt', d.cash, 'tien-mat')}
      {part('Tiền gửi ngân hàng / ví điện tử', d.bank, 'ngan-hang')}
    </>
  )
}
