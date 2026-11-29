import { Link } from 'react-router'
import { Card, PageHeader } from '@kiot/ui'
import { useSession } from '../lib/session'

export function DashboardPage() {
  const s = useSession()
  return (
    <div className="k-page">
      <PageHeader title="Tổng quan" />
      <Card>
        Xin chào <b>{s.me?.user.displayName}</b>. Số liệu bán hàng hôm nay sẽ hiện ở đây khi có module Bán
        hàng và Báo cáo.
      </Card>
    </div>
  )
}

export function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="k-page">
      <PageHeader title={title} />
      <Card>Chức năng đang được xây dựng.</Card>
    </div>
  )
}

export function NotFoundPage() {
  return (
    <div className="k-page">
      <PageHeader title="Không tìm thấy trang" />
      <Link to="/">Về trang Tổng quan</Link>
    </div>
  )
}

/** Không có quyền xem trang (vd. gõ thẳng đường dẫn). */
export function Forbidden() {
  return (
    <div className="k-page">
      <PageHeader title="Không có quyền" />
      <Card>Bạn không có quyền xem trang này ở chi nhánh đang chọn.</Card>
    </div>
  )
}
