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

const ACTIONS: Record<string, string> = {
  CREATE: 'Thêm',
  UPDATE: 'Sửa',
  DELETE: 'Xóa',
  CANCEL: 'Hủy',
  LOGIN: 'Đăng nhập',
  LOGIN_FAILED: 'Đăng nhập sai',
  LOGOUT: 'Đăng xuất',
  EXPORT: 'Xuất file',
  PRINT: 'In',
  POST: 'Ghi chứng từ',
  REPLACE: 'Sửa chứng từ',
  ACTIVATE: 'Cho hoạt động',
  DEACTIVATE: 'Ngừng',
  PERMISSION: 'Phân quyền',
  LOCK: 'Khóa sổ',
}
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
            <input
              className="k-input"
              placeholder="Đối tượng (user, branch, setting…)"
              aria-label="Đối tượng"
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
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
          { key: 'userId', title: 'Người dùng', hidden: true },
          { key: 'module', title: 'Chức năng' },
          { key: 'action', title: 'Thao tác', render: (r) => ACTIONS[r.action] ?? r.action },
          { key: 'entityType', title: 'Đối tượng' },
          { key: 'entityCode', title: 'Mã' },
          {
            key: 'before',
            title: 'Trước',
            render: (r) => <pre className="w-json">{json(r.before)}</pre>,
            exportValue: (r) => json(r.before),
          },
          {
            key: 'after',
            title: 'Sau',
            render: (r) => <pre className="w-json">{json(r.after)}</pre>,
            exportValue: (r) => json(r.after),
          },
          { key: 'ip', title: 'IP', hidden: true },
        ]}
      />
    </div>
  )
}
