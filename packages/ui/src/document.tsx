/**
 * Khung "Phiếu chứng từ" chuẩn: phiếu tạm → hoàn thành → hủy / sao chép / in. Module chỉ truyền nội dung + hành động.
 * Bên trái: dòng hàng; bên phải: thông tin phiếu, tổng tiền, nút.
 */
import type { ReactNode } from 'react'
import { Button, StatusBadge } from './basic'

export interface DocumentActions {
  onSaveDraft?: () => void
  onComplete?: () => void
  onCancel?: () => void
  onCopy?: () => void
  onPrint?: () => void
  onReplace?: () => void
  busy?: boolean
}

export function DocumentFrame({
  title,
  code,
  status,
  main,
  side,
  actions,
}: {
  title: ReactNode
  code?: string
  status?: string
  main: ReactNode
  side: ReactNode
  actions: DocumentActions
}) {
  const a = actions
  const done = status === 'COMPLETED'
  const isNew = !status || status === 'DRAFT'
  return (
    <div className="k-page">
      <div className="k-page__head">
        <h1 className="k-page__title">
          {title} {code && <span className="k-muted">· {code}</span>}
        </h1>
        {status && <StatusBadge status={status} />}
      </div>
      <div className="k-doc">
        <div>{main}</div>
        <div className="k-doc__side">
          {side}
          <div className="k-doc__actions">
            {isNew && a.onSaveDraft && (
              <Button disabled={a.busy} onClick={a.onSaveDraft}>
                Lưu tạm
              </Button>
            )}
            {isNew && a.onComplete && (
              <Button variant="success" disabled={a.busy} onClick={a.onComplete}>
                Hoàn thành
              </Button>
            )}
            {done && a.onReplace && (
              <Button disabled={a.busy} onClick={a.onReplace}>
                Mở phiếu
              </Button>
            )}
            {!isNew && a.onCopy && <Button onClick={a.onCopy}>Sao chép</Button>}
            {!isNew && a.onPrint && <Button onClick={a.onPrint}>In</Button>}
            {status && status !== 'CANCELLED' && a.onCancel && (
              <Button variant="danger" disabled={a.busy} onClick={a.onCancel}>
                Hủy
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
