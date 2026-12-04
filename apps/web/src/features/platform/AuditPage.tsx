import { useState } from 'react'
import type { AuditLogDto, Page } from '@kiot/api-client'
import {
  multiParam,
  MultiSelect,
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
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import { ACTIONS, ENTITIES, moTaThaoTac } from './audit-text'

const json = (v: unknown) => (v === null || v === undefined ? '' : JSON.stringify(v, null, 1))

export function AuditPage() {
  const s = useSession()
  const [range, setRange] = useState(todayRange())
  // Lọc nhiều điều kiện (như KiotViet): nhân viên, tính năng, thao tác — mỗi ô chọn nhiều.
  const [action, setAction] = useState<string[]>([])
  const [entityType, setEntityType] = useState<string[]>([])
  const [userIds, setUserIds] = useState<string[]>([])
  const users = useBranchUsers()
  const page = usePage<AuditLogDto>(
    (cursor) =>
      api.get<Page<AuditLogDto>>('/api/v1/platform/audit-logs', {
        ...rangeToIso(range),
        action: multiParam(action),
        entityType: multiParam(entityType),
        userId: multiParam(userIds),
        cursor,
      }),
    [range.from, range.to, action.join(','), entityType.join(','), userIds.join(','), s.branchId],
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
            <UserMultiSelect label="Nhân viên" users={users} value={userIds} onChange={setUserIds} />
            <MultiSelect
              label="Tính năng"
              options={Object.entries(ENTITIES).map(([k, v]) => ({
                value: k,
                label: v[0]!.toUpperCase() + v.slice(1),
              }))}
              value={entityType}
              onChange={setEntityType}
            />
            <MultiSelect
              label="Thao tác"
              options={Object.entries(ACTIONS).map(([k, v]) => ({ value: k, label: v }))}
              value={action}
              onChange={setAction}
            />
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
