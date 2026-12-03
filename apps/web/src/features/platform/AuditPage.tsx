import { useState } from 'react'
import type { AuditLogDto, Page } from '@kiot/api-client'
import {
  DataTable,
  DateRangePicker,
  ErrorBanner,
  PageHeader,
  formatDateTime,
  rangeToIso,
  todayRange,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { ACTIONS, ENTITIES, moTaThaoTac } from './audit-text'

const json = (v: unknown) => (v === null || v === undefined ? '' : JSON.stringify(v, null, 1))

export function AuditPage() {
  const s = useSession()
  const [range, setRange] = useState(todayRange())
  const [action, setAction] = useState('')
  const [entityType, setEntityType] = useState('')
  const page = usePage<AuditLogDto>(
    (cursor) =>
      api.get<Page<AuditLogDto>>('/api/v1/platform/audit-logs', {
        ...rangeToIso(range),
        action,
        entityType,
        cursor,
      }),
    [range.from, range.to, action, entityType, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader title="Lịch sử thao tác" />
      <ErrorBanner error={page.error} />
      <DataTable
        id="audit"
        exportName="lich-su-thao-tac"
        rows={page.rows}
        rowKey={(r) => r.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        toolbar={
          <>
            <DateRangePicker value={range} onChange={setRange} />
            <select
              className="k-select"
              aria-label="Thao tác"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              <option value="">Mọi thao tác</option>
              {Object.entries(ACTIONS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              className="k-select"
              aria-label="Đối tượng"
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
            >
              <option value="">Mọi tính năng</option>
              {Object.entries(ENTITIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v[0]!.toUpperCase() + v.slice(1)}
                </option>
              ))}
            </select>
          </>
        }
        columns={[
          {
            key: 'at',
            title: 'Thời gian',
            render: (r) => formatDateTime(r.at),
            exportValue: (r) => formatDateTime(r.at),
          },
          {
            key: 'userName',
            title: 'Nhân viên',
            render: (r) => r.userName ?? '',
            exportValue: (r) => r.userName ?? '',
          },
          {
            key: 'entityType',
            title: 'Tính năng',
            render: (r) => ENTITIES[r.entityType] ?? r.entityType,
            exportValue: (r) => ENTITIES[r.entityType] ?? r.entityType,
          },
          {
            key: 'detail',
            title: 'Chi tiết',
            render: (r) => <span data-testid="audit-detail">{moTaThaoTac(r)}</span>,
            exportValue: (r) => moTaThaoTac(r),
          },
          { key: 'action', title: 'Thao tác', hidden: true, render: (r) => ACTIONS[r.action] ?? r.action },
          { key: 'entityCode', title: 'Mã', hidden: true },
          {
            key: 'before',
            title: 'Trước',
            hidden: true,
            render: (r) => <pre className="w-json">{json(r.before)}</pre>,
            exportValue: (r) => json(r.before),
          },
          {
            key: 'after',
            title: 'Sau',
            hidden: true,
            render: (r) => <pre className="w-json">{json(r.after)}</pre>,
            exportValue: (r) => json(r.after),
          },
          { key: 'ip', title: 'IP', hidden: true },
        ]}
      />
    </div>
  )
}
