/** Báo cáo công nợ — tuổi nợ theo từng chứng từ (06): khách hàng / nhà cung cấp, chi nhánh hoặc cả chuỗi (theo quyền). */
import { useEffect, useState } from 'react'
import type { DebtAgingRowDto } from '@kiot/api-client'
import { DataTable, ErrorBanner, PageHeader, formatMoney } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

export function DebtAgingPage() {
  const s = useSession()
  const [type, setType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER')
  const [branch, setBranch] = useState('')
  const [rows, setRows] = useState<DebtAgingRowDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    setErr(null)
    void api
      .get<{ items: DebtAgingRowDto[] }>('/api/v1/partners/debt-aging', {
        partnerType: type,
        branchId: branch,
      })
      .then((r) => setRows(r.items))
      .catch(setErr)
  }, [type, branch, s.branchId])
  const sum = (k: keyof DebtAgingRowDto) => rows.reduce((a, r) => a + BigInt(String(r[k])), 0n).toString()
  const money = (k: keyof DebtAgingRowDto) => ({
    key: k,
    title:
      {
        d0_30: '0–30 ngày',
        d31_60: '31–60',
        d61_90: '61–90',
        d90p: '> 90 ngày',
        unallocatedCredit: 'Khoản có',
        total: 'Tổng nợ',
      }[k as string] ?? k,
    align: 'right' as const,
    width: 120,
    render: (r: DebtAgingRowDto) => formatMoney(String(r[k])),
  })
  return (
    <div className="k-page">
      <PageHeader title="Báo cáo công nợ — tuổi nợ" />
      <ErrorBanner error={err} />
      <DataTable
        id="debt-aging"
        rows={rows}
        rowKey={(r) => r.partnerId}
        exportName="tuoi-no"
        toolbar={
          <>
            <select
              className="k-select"
              aria-label="Đối tượng"
              value={type}
              onChange={(e) => setType(e.target.value as 'CUSTOMER' | 'SUPPLIER')}
            >
              <option value="CUSTOMER">Khách hàng (phải thu)</option>
              <option value="SUPPLIER">Nhà cung cấp (phải trả)</option>
            </select>
            {s.can('partners.other_branch.view') && (
              <select
                className="k-select"
                aria-label="Chi nhánh"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
              >
                <option value="">Chi nhánh đang làm</option>
                <option value="ALL">Tất cả chi nhánh</option>
              </select>
            )}
          </>
        }
        columns={[
          { key: 'code', title: 'Mã', width: 110 },
          { key: 'name', title: 'Tên' },
          money('d0_30'),
          money('d31_60'),
          money('d61_90'),
          money('d90p'),
          money('unallocatedCredit'),
          money('total'),
        ]}
      />
      {rows.length > 0 && (
        <p>
          Tổng: <b>{formatMoney(sum('total'))}</b> · trong đó quá 90 ngày: <b>{formatMoney(sum('d90p'))}</b>
        </p>
      )}
      <p className="k-muted">
        Tuổi tính theo phần còn nợ của từng chứng từ (không gộp cả khoản nợ vào chứng từ cũ nhất).
      </p>
    </div>
  )
}
