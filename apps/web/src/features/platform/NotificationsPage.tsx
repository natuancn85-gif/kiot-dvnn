import type { NotificationDto, Page } from '@kiot/api-client'
import { Button, DataTable, ErrorBanner, PageHeader, formatDateTime } from '@kiot/ui'
import { api } from '../../lib/api'
import { usePage } from '../../lib/use-page'

/** Tên mẫu thông báo → câu hiển thị. Module gửi thông báo thêm mẫu vào đây. */
export const NOTIFICATION_TEXT: Record<string, (d: Record<string, unknown>) => string> = {
  NEG_STOCK: (d) => `Cảnh báo bán âm kho${d.code ? `: ${d.code}` : ''}`,
  TRANSFER_DISCREPANCY: (d) => `Phiếu chuyển ${d.code ?? ''} có báo lệch`,
}

export function NotificationsPage() {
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
        onRowClick={async (n) => {
          if (!n.readAt) {
            await api.post(`/api/v1/platform/notifications/${n.id}/read`, undefined, { branch: false })
            page.setRows((r) =>
              r.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)),
            )
          }
        }}
        columns={[
          { key: 'createdAt', title: 'Thời gian', render: (n) => formatDateTime(n.createdAt) },
          {
            key: 'template',
            title: 'Nội dung',
            render: (n) => (
              <span style={{ fontWeight: n.readAt ? 400 : 600 }}>
                {NOTIFICATION_TEXT[n.template]?.(n.data) ?? n.template}
              </span>
            ),
          },
          { key: 'readAt', title: 'Đã đọc', render: (n) => (n.readAt ? '✓' : '') },
        ]}
      />
    </div>
  )
}
