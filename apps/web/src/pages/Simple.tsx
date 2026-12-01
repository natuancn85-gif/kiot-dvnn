import { Link } from 'react-router'
import { Card, PageHeader } from '@kiot/ui'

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
