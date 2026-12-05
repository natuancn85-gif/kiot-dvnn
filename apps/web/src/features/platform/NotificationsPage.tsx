import type { NotificationDto, Page } from '@kiot/api-client'
import { Badge, Button, DataTable, ErrorBanner, PageHeader, formatDateTime } from '@kiot/ui'
import { useNavigate } from 'react-router'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { OWNER_ALERT_TEMPLATES, showNotification } from './notification-text'

export { NOTIFICATION_TEXT, showNotification } from './notification-text'

/** Mở trang của thông báo: đánh dấu đã đọc, đổi sang chi nhánh của thông báo nếu khác chi nhánh đang làm. */
export function useOpenNotification() {
  const s = useSession()
  const nav = useNavigate()
  const branchName = (id: unknown) => s.me?.branches.find((b) => b.id === id)?.name ?? 'chi nhánh khác'
  const open = async (n: NotificationDto) => {
    // CR-054: cảnh báo cần Chủ cửa hàng xem không tự hết khi mở — chỉ hết khi Chủ cửa hàng bấm "Đã xem".
    if (!n.readAt && !OWNER_ALERT_TEMPLATES.split(',').includes(n.template))
      await api
        .post(`/api/v1/platform/notifications/${n.id}/read`, undefined, { branch: false })
        .catch(() => {})
    const to = showNotification(n, { branchName }).to
    if (!to) return
    if (n.branchId && n.branchId !== s.branchId && s.me?.branches.some((b) => b.id === n.branchId))
      await s.switchBranch(n.branchId)
    // Đang ở đúng trang danh sách đó: trang chỉ đọc `?q=` lúc mở → tải lại để ô tìm nhận mã chứng từ.
    if (to.split('?')[0] === window.location.pathname) window.location.assign(to)
    else void nav(to)
  }
  return { open, branchName }
}

export function NotificationsPage() {
  const { open, branchName } = useOpenNotification()
  const page = usePage<NotificationDto>(
    (cursor) =>
      api.get<Page<NotificationDto>>('/api/v1/platform/notifications', { cursor }, { branch: false }),
    [],
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Thông báo"
        actions={
          <Button
            onClick={async () => {
              await api.post('/api/v1/platform/notifications/read-all', undefined, { branch: false })
              await page.reload()
            }}
          >
            Đánh dấu đã đọc tất cả
          </Button>
        }
      />
      <ErrorBanner error={page.error} />
      <DataTable
        id="notifications"
        rows={page.rows}
        rowKey={(n) => n.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        empty="Chưa có thông báo"
        onRowClick={async (n) => {
          if (!OWNER_ALERT_TEMPLATES.split(',').includes(n.template))
            page.setRows((r) =>
              r.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)),
            )
          await open(n)
        }}
        columns={[
          { key: 'createdAt', title: 'Thời gian', width: 150, render: (n) => formatDateTime(n.createdAt) },
          {
            key: 'template',
            title: 'Nội dung',
            render: (n) => {
              const x = showNotification(n, { branchName })
              return (
                <span style={{ fontWeight: n.readAt ? 400 : 600 }}>
                  {x.title}
                  {x.detail && <span className="k-muted"> · {x.detail}</span>}
                </span>
              )
            },
            exportValue: (n) => showNotification(n, { branchName }).title,
          },
          {
            key: 'branchId',
            title: 'Chi nhánh',
            width: 180,
            render: (n) => (n.branchId ? branchName(n.branchId) : ''),
          },
          {
            key: 'readAt',
            title: 'Trạng thái',
            width: 110,
            render: (n) =>
              n.readAt ? <span className="k-muted">Đã đọc</span> : <Badge tone="info">Mới</Badge>,
          },
        ]}
      />
    </div>
  )
}
