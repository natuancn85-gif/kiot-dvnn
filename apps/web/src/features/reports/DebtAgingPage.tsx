/** Báo cáo công nợ — tuổi nợ theo từng chứng từ (06): khách hàng / nhà cung cấp, 1 chi nhánh, từng chi nhánh hoặc cả chuỗi (theo quyền). */
import { useEffect, useMemo, useState } from 'react'
import type { DebtAgingRowDto } from '@kiot/api-client'
import { businessDate, toD } from '@kiot/domain-core'
import { DataTable, ErrorBanner, PageHeader, TextField, formatMoney } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { SumCards, matchText, sumOf } from './report-ui'

type Only = '' | 'd31' | 'd61' | 'd90' | 'credit'

export function DebtAgingPage() {
  const s = useSession()
  const [type, setType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER')
  const [branch, setBranch] = useState('')
  const [asOf, setAsOf] = useState(businessDate(new Date()))
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<Only>('')
  const [all, setAll] = useState<DebtAgingRowDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    let stale = false
    setErr(null)
    setLoading(true)
    void api
      .get<{ items: DebtAgingRowDto[] }>('/api/v1/partners/debt-aging', {
        partnerType: type,
        ...(branch ? { branchId: branch } : {}),
        ...(asOf ? { asOf } : {}),
      })
      .then((r) => !stale && setAll(r.items))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [type, branch, asOf, s.branchId])
  const rows = useMemo(
    () =>
      all.filter((r) => {
        if (q.trim() && !matchText(`${r.code} ${r.name}`, q)) return false
        const pos = (v: string | number) => toD(String(v)).greaterThan(0)
        switch (only) {
          case 'd31':
            return pos(r.d31_60) || pos(r.d61_90) || pos(r.d90p)
          case 'd61':
            return pos(r.d61_90) || pos(r.d90p)
          case 'd90':
            return pos(r.d90p)
          case 'credit':
            return pos(r.unallocatedCredit)
          default:
            return true
        }
      }),
    [all, q, only],
  )
  const sum = (k: keyof DebtAgingRowDto) => sumOf(rows, (r) => String(r[k]))
  const TITLES: Record<string, string> = {
    d0_30: '0–30 ngày',
    d31_60: '31–60 ngày',
    d61_90: '61–90 ngày',
    d90p: 'Trên 90 ngày',
    unallocatedCredit: 'Khoản có',
    total: 'Tổng nợ',
  }
  const money = (k: keyof DebtAgingRowDto) => ({
    key: k,
    title: TITLES[k as string] ?? String(k),
    align: 'right' as const,
    width: 120,
    render: (r: DebtAgingRowDto) => formatMoney(String(r[k])),
    exportValue: (r: DebtAgingRowDto) => String(r[k]),
  })
  const keys: (keyof DebtAgingRowDto)[] = ['d0_30', 'd31_60', 'd61_90', 'd90p', 'unallocatedCredit', 'total']
  const otherBranches = s.can('partners.other_branch.view') && (s.me?.branches.length ?? 0) > 1
  return (
    <div className="k-page">
      <PageHeader
        title="Báo cáo công nợ — tuổi nợ"
        actions={
          otherBranches ? (
            <select
              className="k-select"
              aria-label="Chi nhánh"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            >
              <option value="">Chi nhánh đang làm</option>
              <option value="ALL">Tất cả chi nhánh</option>
              {s.me!.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />
      <div className="k-filters">
        <select
          className="k-select"
          aria-label="Đối tượng"
          value={type}
          onChange={(e) => setType(e.target.value as 'CUSTOMER' | 'SUPPLIER')}
        >
          <option value="CUSTOMER">Khách hàng (phải thu)</option>
          <option value="SUPPLIER">Nhà cung cấp (phải trả)</option>
        </select>
        <TextField
          type="date"
          aria-label="Tính đến ngày"
          title="Tính tuổi nợ đến ngày"
          value={asOf}
          max={businessDate(new Date())}
          onChange={setAsOf}
        />
        <TextField
          aria-label="Tìm"
          placeholder={type === 'CUSTOMER' ? 'Tìm mã, tên khách' : 'Tìm mã, tên nhà cung cấp'}
          value={q}
          onChange={setQ}
        />
        <select
          className="k-select"
          aria-label="Tuổi nợ"
          value={only}
          onChange={(e) => setOnly(e.target.value as Only)}
        >
          <option value="">Mọi khoản nợ</option>
          <option value="d31">Có nợ quá 30 ngày</option>
          <option value="d61">Có nợ quá 60 ngày</option>
          <option value="d90">Có nợ quá 90 ngày</option>
          <option value="credit">Có khoản trả trước (khoản có)</option>
        </select>
      </div>
      <ErrorBanner error={err} />
      <SumCards
        items={[
          {
            label: type === 'CUSTOMER' ? 'Tổng phải thu' : 'Tổng phải trả',
            value: sum('total'),
            tone: 'primary',
          },
          { label: '0–30 ngày', value: sum('d0_30'), tone: 'neutral' },
          {
            label: '31–90 ngày',
            value: toD(sum('d31_60'))
              .plus(toD(sum('d61_90')))
              .toString(),
            tone: 'neutral',
          },
          { label: 'Quá 90 ngày', value: sum('d90p'), tone: 'bad' },
        ]}
      />
      <DataTable
        id="debt-aging"
        rows={rows}
        rowKey={(r) => r.partnerId}
        loading={loading}
        exportName="tuoi-no"
        empty="Không có khoản nợ khớp bộ lọc"
        sums={{
          code: 'Tổng',
          name: `${rows.length} ${type === 'CUSTOMER' ? 'khách' : 'nhà cung cấp'}`,
          ...Object.fromEntries(keys.map((k) => [k, formatMoney(sum(k))])),
        }}
        columns={[
          { key: 'code', title: 'Mã', width: 110 },
          { key: 'name', title: 'Tên' },
          ...keys.map(money),
        ]}
      />
      <p className="k-muted">
        Tuổi tính theo phần còn nợ của từng chứng từ (không gộp cả khoản nợ vào chứng từ cũ nhất).
      </p>
    </div>
  )
}
