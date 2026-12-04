/**
 * Tờ khai thuế hộ kinh doanh (CR-037): xem số liệu tờ khai quý (mẫu 01/CNKD) / năm (thông báo doanh thu 01/TKN-CNKD) theo
 * ngành nghề, lập tờ khai (chụp số liệu), đánh dấu đã nộp sau khi nộp trên Cổng thuế điện tử, tờ khai bổ sung.
 */
import { useCallback, useEffect, useState } from 'react'
import { businessDate } from '@kiot/domain-core'
import {
  Badge,
  Button,
  type Column,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  formatDateTime,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { SumCards } from '../reports/report-ui'
import type { Declaration, DeclarationPreview, QuarterResult } from './types'
import './accounting.css'

const pct = (v: string) => `${v.replace('.', ',')}%`
const period = (x: { form: string; year: number; quarter: number | null }) =>
  x.form === 'HKD_QUARTER' ? `Quý ${x.quarter}/${x.year}` : `Năm ${x.year}`

export function QuarterTable({ q }: { q: QuarterResult }) {
  const profit = q.effectiveMethod === 'PROFIT'
  return (
    <div className="k-table-wrap">
      <table className="k-table" data-testid={`quarter-${q.quarter}`}>
        <thead>
          <tr>
            <th>Ngành nghề</th>
            <th className="k-num">Doanh thu</th>
            <th className="k-num">Tỷ lệ GTGT</th>
            <th className="k-num">Thuế GTGT</th>
            {!profit && (
              <>
                <th className="k-num">Doanh thu được trừ</th>
                <th className="k-num">Tỷ lệ TNCN</th>
                <th className="k-num">Thuế TNCN</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {q.lines.map((l) => (
            <tr key={l.group}>
              <td>{l.label}</td>
              <td className="k-num">{formatMoney(l.revenue)}</td>
              <td className="k-num">{pct(l.vatRate)}</td>
              <td className="k-num">{formatMoney(l.vat)}</td>
              {!profit && (
                <>
                  <td className="k-num">{formatMoney(l.pitDeduction)}</td>
                  <td className="k-num">{pct(l.pitRate)}</td>
                  <td className="k-num">{formatMoney(l.pit)}</td>
                </>
              )}
            </tr>
          ))}
          <tr className="k-acc-total">
            <td>Tổng cộng</td>
            <td className="k-num">{formatMoney(q.revenue)}</td>
            <td />
            <td className="k-num">{formatMoney(q.vat)}</td>
            {!profit && (
              <>
                <td />
                <td />
                <td className="k-num">{formatMoney(q.pit)}</td>
              </>
            )}
          </tr>
        </tbody>
      </table>
      {profit && (
        <table className="k-table k-table--plain" style={{ maxWidth: 560, marginTop: 8 }}>
          <tbody>
            <tr>
              <td>Doanh thu</td>
              <td className="k-num">{formatMoney(q.revenue)}</td>
            </tr>
            <tr>
              <td>Chi phí hợp lý (giá vốn + chi phí khác)</td>
              <td className="k-num">{formatMoney(q.expenses)}</td>
            </tr>
            <tr>
              <td>Thu nhập tính thuế</td>
              <td className="k-num">{formatMoney(q.taxableIncome)}</td>
            </tr>
            <tr className="k-acc-total">
              <td>Thuế TNCN tạm tính ({pct(q.profitRate ?? '0')})</td>
              <td className="k-num">{formatMoney(q.pit)}</td>
            </tr>
          </tbody>
        </table>
      )}
      {q.notes.length > 0 && (
        <ul className="k-acc-notes">
          {q.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PreviewView({ p }: { p: DeclarationPreview }) {
  return (
    <>
      <div className="k-acc-head">
        <span>
          Người nộp thuế: <b>{p.taxpayer.taxpayerName ?? p.taxpayer.branchName}</b>
        </span>
        <span>
          Mã số thuế: <b>{p.taxpayer.taxCode ?? 'chưa khai'}</b>
        </span>
        <span>
          Cách tính TNCN: <b>{p.method === 'PROFIT' ? 'theo lợi nhuận' : 'theo tỷ lệ % doanh thu'}</b>
        </span>
      </div>
      <SumCards
        items={[
          { label: 'Doanh thu tính thuế', value: p.revenue, tone: 'primary' },
          { label: 'Thuế GTGT phải nộp', value: p.vat, tone: 'bad' },
          { label: 'Thuế TNCN phải nộp', value: p.pit, tone: 'bad' },
        ]}
      />
      {p.revenueNoticeOnly && (
        <div className="k-alert k-alert--info">
          Doanh thu cả năm không quá 500 triệu đồng: chỉ thông báo doanh thu (mẫu 01/TKN-CNKD), không phải nộp
          thuế.
        </div>
      )}
      {p.quarters.map((q) => (
        <section key={q.quarter}>
          {p.quarters.length > 1 && <h3 className="k-acc-section">Quý {q.quarter}</h3>}
          <QuarterTable q={q} />
        </section>
      ))}
      <p className="k-muted">{p.note}</p>
    </>
  )
}

export function TaxDeclarationsPage() {
  const { can } = useSession()
  const toast = useToast()
  const today = businessDate(new Date())
  const curQ = Math.floor((Number.parseInt(today.slice(5, 7), 10) - 1) / 3) + 1
  const [year, setYear] = useState(Number.parseInt(today.slice(0, 4), 10))
  const [kind, setKind] = useState<string>(`Q${curQ}`)
  const [p, setP] = useState<DeclarationPreview | null>(null)
  const [list, setList] = useState<Declaration[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<Declaration | null>(null)
  const [del, setDel] = useState<Declaration | null>(null)
  const form = kind === 'Y' ? 'HKD_YEAR' : 'HKD_QUARTER'
  const quarter = kind === 'Y' ? undefined : Number.parseInt(kind.slice(1), 10)

  const loadList = useCallback(async () => {
    const r = await api.get<{ items: Declaration[] }>('/api/v1/accounting/tax-declarations', { year })
    setList(r.items)
  }, [year])
  useEffect(() => {
    let stale = false
    setErr(null)
    setP(null)
    void api
      .get<DeclarationPreview>('/api/v1/accounting/tax-declarations/preview', {
        form,
        year,
        ...(quarter ? { quarter } : {}),
      })
      .then((x) => !stale && setP(x))
      .catch((e) => !stale && setErr(e))
    void loadList().catch(setErr)
    return () => {
      stale = true
    }
  }, [form, year, quarter, loadList])

  const create = async () => {
    setBusy(true)
    try {
      const d = await api.post<Declaration>('/api/v1/accounting/tax-declarations', {
        form,
        year,
        ...(quarter ? { quarter } : {}),
      })
      toast.success(d.revision ? `Đã lập tờ khai bổ sung lần ${d.revision}` : 'Đã lập tờ khai')
      await loadList()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const submit = async (d: Declaration) => {
    try {
      await api.post(`/api/v1/accounting/tax-declarations/${d.id}/submit`)
      toast.success('Đã đánh dấu tờ khai đã nộp')
      setView(null)
      await loadList()
    } catch (e) {
      setErr(e)
    }
  }
  const open = async (d: Declaration) => {
    try {
      setView(await api.get<Declaration>(`/api/v1/accounting/tax-declarations/${d.id}`))
    } catch (e) {
      setErr(e)
    }
  }

  const cols: Column<Declaration>[] = [
    { key: 'code', title: 'Mã', width: 110, render: (d) => <b>{d.code}</b> },
    {
      key: 'period',
      title: 'Kỳ tính thuế',
      width: 130,
      render: (d) => period(d),
      exportValue: (d) => period(d),
    },
    {
      key: 'revision',
      title: 'Lần khai',
      width: 130,
      render: (d) => (d.revision ? `Bổ sung lần ${d.revision}` : 'Lần đầu'),
    },
    { key: 'revenue', title: 'Doanh thu', align: 'right', width: 140, render: (d) => formatMoney(d.revenue) },
    { key: 'vat', title: 'Thuế GTGT', align: 'right', width: 120, render: (d) => formatMoney(d.vat) },
    { key: 'pit', title: 'Thuế TNCN', align: 'right', width: 120, render: (d) => formatMoney(d.pit) },
    {
      key: 'status',
      title: 'Trạng thái',
      width: 120,
      render: (d) =>
        d.status === 'SUBMITTED' ? <Badge tone="success">Đã nộp</Badge> : <Badge tone="warning">Nháp</Badge>,
    },
    {
      key: 'createdAt',
      title: 'Ngày lập',
      width: 150,
      render: (d) => formatDateTime(d.submittedAt ?? d.createdAt),
    },
  ]

  const cy = Number.parseInt(today.slice(0, 4), 10)
  const years = [cy, cy - 1, cy - 2].filter((y) => y >= 2020)
  return (
    <div className="k-page">
      <PageHeader
        title="Tờ khai thuế"
        actions={
          can('accounting.tax.manage') ? (
            <Button variant="primary" disabled={busy || !p} onClick={() => void create()}>
              Lập tờ khai {p ? period(p) : ''}
            </Button>
          ) : undefined
        }
      />
      <div className="k-filters">
        <select
          className="k-select"
          aria-label="Năm"
          value={year}
          onChange={(e) => setYear(Number.parseInt(e.target.value, 10))}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              Năm {y}
            </option>
          ))}
        </select>
        <select className="k-select" aria-label="Kỳ" value={kind} onChange={(e) => setKind(e.target.value)}>
          {[1, 2, 3, 4].map((q) => (
            <option key={q} value={`Q${q}`}>
              Quý {q}
            </option>
          ))}
          <option value="Y">Cả năm</option>
        </select>
      </div>
      <ErrorBanner error={err} />
      {p && <PreviewView p={p} />}
      <h2 className="k-acc-section">Tờ khai đã lập năm {year}</h2>
      <DataTable
        id="tax-declarations"
        rows={list}
        rowKey={(d) => d.id}
        columns={cols}
        onRowClick={(d) => void open(d)}
        exportName={`to-khai-${year}`}
        empty="Chưa lập tờ khai nào"
      />
      {view && (
        <Modal
          open
          wide
          title={`${view.code} — ${period(view)}${view.revision ? ` (bổ sung lần ${view.revision})` : ''}`}
          onClose={() => setView(null)}
          footer={
            <>
              {view.status === 'DRAFT' && can('accounting.tax.manage') && (
                <>
                  <Button variant="danger" onClick={() => setDel(view)}>
                    Xóa nháp
                  </Button>
                  <Button variant="primary" onClick={() => void submit(view)}>
                    Đánh dấu đã nộp
                  </Button>
                </>
              )}
              <Button onClick={() => window.print()}>In</Button>
              <Button onClick={() => setView(null)}>Đóng</Button>
            </>
          }
        >
          {view.data && <PreviewView p={view.data} />}
          <p className="k-muted">
            Số liệu chụp lúc lập tờ khai. Nộp trên Cổng thuế điện tử rồi bấm "Đánh dấu đã nộp"; có thay đổi
            sau khi nộp thì lập lại để có tờ khai bổ sung.
          </p>
        </Modal>
      )}
      <ConfirmDialog
        open={!!del}
        danger
        title="Xóa tờ khai nháp?"
        onClose={() => setDel(null)}
        onConfirm={async () => {
          try {
            await api.del(`/api/v1/accounting/tax-declarations/${del!.id}`)
            toast.success('Đã xóa tờ khai nháp')
            setView(null)
            await loadList()
          } catch (e) {
            setErr(e)
          } finally {
            setDel(null)
          }
        }}
      />
    </div>
  )
}
