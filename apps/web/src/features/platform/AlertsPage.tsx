/**
 * CR-054 (chủ dự án 05/12/2026): trang "Cảnh báo" — nơi riêng để Chủ cửa hàng xem mọi việc nhạy cảm người khác đã làm (hủy / sửa
 * chứng từ, trả hàng, xuất hủy, xuất nội bộ, kiểm kho); người làm / người lập cũng thấy việc của mình ở đây. Cảnh báo chỉ
 * chuyển sang "Chủ đã xem" khi Chủ cửa hàng bấm "Đã xem".
 */
import { useState } from 'react'
import type { NotificationDto, Page } from '@kiot/api-client'
import { Badge, Button, DataTable, ErrorBanner, PageHeader, Tabs, formatDateTime } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { useOpenNotification } from './NotificationsPage'
import { OWNER_ALERT_TEMPLATES, ownerAlertText } from './notification-text'

type Tab = 'unread' | 'all'

export function AlertsPage() {
  const s = useSession()
  const owner = !!s.me?.user.isOwner
  const { open, branchName } = useOpenNotification()
  const [tab, setTab] = useState<Tab>('unread')
  const page = usePage<NotificationDto>(
    (cursor) =>
      api.get<Page<NotificationDto>>(
        '/api/v1/platform/notifications',
        { cursor, template: OWNER_ALERT_TEMPLATES, ...(tab === 'unread' ? { unread: true } : {}) },
        { branch: false },
      ),
    [tab],
  )
  const seen = async (ids: string[]) => {
    for (const id of ids)
      await api
        .post(`/api/v1/platform/notifications/${id}/read`, undefined, { branch: false })
        .catch(() => {})
    await page.reload()
    window.dispatchEvent(new Event('k-alerts-changed'))
  }
  const waiting = page.rows.filter((n) => !n.readAt)
  return (
    <div className="k-page">
      <PageHeader
        title="Cảnh báo"
        actions={
          owner && waiting.length > 0 ? (
            <Button onClick={() => void seen(waiting.map((n) => n.id))}>Đã xem tất cả</Button>
          ) : undefined
        }
      />
      <p className="k-muted">
        {owner
          ? 'Việc nhạy cảm do nhân viên làm: hủy / sửa chứng từ, trả hàng, xuất hủy, xuất dùng nội bộ, kiểm kho. Cảnh báo còn hiện ở đầu mọi trang (của anh / chị và của nhân viên) cho đến khi bấm "Đã xem".'
          : 'Việc nhạy cảm bạn đã làm hoặc chứng từ của bạn bị hủy / sửa. Chủ cửa hàng đã được báo; cảnh báo chỉ hết khi Chủ cửa hàng bấm "Đã xem".'}
      </p>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'unread', label: owner ? 'Chưa xem' : 'Chờ chủ xem' },
          { key: 'all', label: 'Tất cả' },
        ]}
      />
      <ErrorBanner error={page.error} />
      <DataTable
        id="owner-alerts"
        rows={page.rows}
        rowKey={(n) => n.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        empty={tab === 'unread' ? 'Không có cảnh báo nào đang chờ' : 'Chưa có cảnh báo'}
        columns={[
          { key: 'createdAt', title: 'Thời gian', width: 150, render: (n) => formatDateTime(n.createdAt) },
          {
            key: 'what',
            title: 'Việc đã làm',
            render: (n) => {
              const t = ownerAlertText(n)
              return (
                <div>
                  <b>{t.title}</b>
                  {t.detail && <div className="k-muted">{t.detail}</div>}
                </div>
              )
            },
          },
          {
            key: 'branch',
            title: 'Chi nhánh',
            width: 170,
            render: (n) => (n.branchId ? branchName(n.branchId) : ''),
          },
          {
            key: 'status',
            title: 'Tình trạng',
            width: 190,
            render: (n) =>
              n.readAt ? (
                <Badge tone="success">Chủ đã xem {formatDateTime(n.readAt)}</Badge>
              ) : (
                <Badge tone="danger">{owner ? 'Chưa xem' : 'Chờ chủ xem'}</Badge>
              ),
          },
          {
            key: 'act',
            title: '',
            width: 170,
            render: (n) => (
              <span style={{ display: 'flex', gap: 6 }}>
                {ownerAlertText(n).to && <Button onClick={() => void open(n)}>Mở chứng từ</Button>}
                {owner && !n.readAt && <Button onClick={() => void seen([n.id])}>Đã xem</Button>}
              </span>
            ),
          },
        ]}
      />
    </div>
  )
}
