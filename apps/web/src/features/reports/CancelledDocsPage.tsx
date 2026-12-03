/**
 * Chứng từ đã hủy (S17): ngày gốc (giữ nguyên số liệu) và ngày hủy (ghi âm), người hủy, lý do, chứng từ thay thế (sửa).
 */
import { useState } from 'react'
import type { Page } from '@kiot/api-client'
import { businessDate } from '@kiot/domain-core'
import {
  DataTable,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  TextField,
  formatDate,
  formatDateTime,
  formatMoney,
  type DateRange,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { useDebounced } from './report-ui'
import { DOC_NAMES, type CancelledDocRow } from './types'

export function CancelledDocsPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [docType, setDocType] = useState('')
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim())
  const scope = useBranchScope()
  const page = usePage<CancelledDocRow>(
    (cursor) =>
      api.get<Page<CancelledDocRow>>('/api/v1/reports/cancelled-docs', {
        from: range.from,
        to: range.to,
        docType,
        ...(dq ? { q: dq } : {}),
        ...(scope.param ? { branchId: scope.param } : {}),
        cursor,
      }),
    [range.from, range.to, docType, dq, scope.key, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Chứng từ đã hủy"
        actions={scope.multi ? <BranchPicker value={scope.ids} onChange={scope.setIds} /> : undefined}
      />
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
        <select
          className="k-select"
          aria-label="Loại chứng từ"
          value={docType}
          onChange={(e) => setDocType(e.target.value)}
        >
          <option value="">Mọi loại chứng từ</option>
          {Object.entries(DOC_NAMES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <TextField aria-label="Tìm" placeholder="Tìm mã phiếu, lý do, người hủy" value={q} onChange={setQ} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="cancelled-docs"
        rows={page.rows}
        rowKey={(x) => `${x.docType}-${x.docId}`}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        exportName="chung-tu-da-huy"
        columns={[
          { key: 'code', title: 'Mã', width: 150 },
          ...(scope.ids.length ? [{ key: 'branchName', title: 'Chi nhánh', width: 160 }] : []),
          { key: 'docType', title: 'Loại', width: 130, render: (x) => DOC_NAMES[x.docType] ?? x.docType },
          { key: 'originalDate', title: 'Ngày gốc', width: 100, render: (x) => formatDate(x.originalDate) },
          { key: 'cancelledAt', title: 'Hủy lúc', width: 140, render: (x) => formatDateTime(x.cancelledAt) },
          { key: 'cancelledByName', title: 'Người hủy', width: 130 },
          { key: 'reason', title: 'Lý do' },
          { key: 'replacedByCode', title: 'Thay bằng', width: 150 },
          { key: 'value', title: 'Giá trị', align: 'right', width: 120, render: (x) => formatMoney(x.value) },
        ]}
      />
      <p className="k-muted">
        Hủy chứng từ ghi số âm vào ngày hủy; số liệu ngày gốc giữ nguyên. Sửa chứng từ = hủy bản cũ + lập bản
        mới (cột "Thay bằng").
      </p>
    </div>
  )
}
