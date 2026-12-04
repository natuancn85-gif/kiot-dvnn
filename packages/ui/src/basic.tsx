import { type ButtonHTMLAttributes, type ReactNode, useEffect, useState } from 'react'

export function Button({
  variant,
  size,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'success' | 'danger' | 'ghost'
  size?: 'sm'
}) {
  return (
    <button
      type="button"
      className={['k-btn', variant && `k-btn--${variant}`, size && `k-btn--${size}`, className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  )
}

export function Badge({
  tone,
  children,
}: {
  tone?: 'success' | 'danger' | 'warning' | 'info'
  children: ReactNode
}) {
  return <span className={'k-badge' + (tone ? ` k-badge--${tone}` : '')}>{children}</span>
}

/** Trạng thái chứng từ / danh mục → nhãn tiếng Việt. */
export const STATUS_LABEL: Record<
  string,
  { label: string; tone?: 'success' | 'danger' | 'warning' | 'info' }
> = {
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'danger' },
  REVOKED: { label: 'Đã thu hồi', tone: 'danger' },
  DRAFT: { label: 'Phiếu tạm', tone: 'warning' },
  COMPLETED: { label: 'Hoàn thành', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
  IN_TRANSIT: { label: 'Đang chuyển', tone: 'info' },
  // CR-041: chuyển tiền giữa chi nhánh đang chờ chi nhánh nhận.
  SENT: { label: 'Đang chuyển', tone: 'info' },
  RECEIVED: { label: 'Đã nhận', tone: 'success' },
  PROCESSING: { label: 'Đang xử lý', tone: 'info' },
  // 12/2026: đủ mọi trạng thái trong CSDL — không bao giờ hiện mã tiếng Anh.
  CLOSED: { label: 'Đã đóng' },
  DONE: { label: 'Đã xong', tone: 'success' },
  FAILED: { label: 'Lỗi', tone: 'danger' },
  FAILED_DELIVERY: { label: 'Giao thất bại', tone: 'danger' },
  IN_PROGRESS: { label: 'Đang thực hiện', tone: 'info' },
  ISSUED: { label: 'Đã phát hành', tone: 'success' },
  NEW: { label: 'Mới', tone: 'info' },
  OK: { label: 'Bình thường', tone: 'success' },
  OPEN: { label: 'Đang mở', tone: 'info' },
  POSTED: { label: 'Đã ghi sổ', tone: 'success' },
  PROBLEMS: { label: 'Có vấn đề', tone: 'warning' },
  RECOVERED: { label: 'Đã bù đủ', tone: 'success' },
  RESOLVED: { label: 'Đã xử lý', tone: 'success' },
  RUNNING: { label: 'Đang chạy', tone: 'info' },
  USED: { label: 'Đã dùng' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'info' },
  DELIVERING: { label: 'Đang giao', tone: 'info' },
  PARTIAL: { label: 'Giao một phần', tone: 'warning' },
}
export const StatusBadge = ({ status }: { status: string }) => {
  const s = STATUS_LABEL[status] ?? { label: /^[A-Z_]+$/.test(status) ? 'Khác' : status }
  return <Badge tone={s.tone}>{s.label}</Badge>
}

export function Spinner() {
  return <span className="k-spinner" role="status" aria-label="Đang tải" />
}
export function EmptyState({ children }: { children?: ReactNode }) {
  return <div className="k-empty">{children ?? 'Chưa có dữ liệu'}</div>
}
export function Card({ children, title }: { children: ReactNode; title?: ReactNode }) {
  return (
    <div className="k-card">
      {title && <div className="k-card__title">{title}</div>}
      {children}
    </div>
  )
}
export function PageHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <div className="k-page__head">
      <h1 className="k-page__title">{title}</h1>
      {actions}
    </div>
  )
}
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { key: T; label: ReactNode }[]
  value: T
  onChange: (k: T) => void
}) {
  return (
    <div className="k-tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={t.key === value}
          className={'k-tab' + (t.key === value ? ' k-tab--active' : '')}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="k-modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className={'k-modal' + (wide ? ' k-modal--wide' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
      >
        <div className="k-modal__head">
          <span>{title}</span>
          <button className="k-btn k-btn--ghost k-btn--sm" onClick={onClose} aria-label="Đóng">
            ✕
          </button>
        </div>
        <div className="k-modal__body">{children}</div>
        {footer && <div className="k-modal__foot">{footer}</div>}
      </div>
    </div>
  )
}

/** Hộp xác nhận. requireReason = bắt nhập lý do (dùng cho Hủy chứng từ — mọi lần hủy phải có lý do, 01 A1). */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = 'Đồng ý',
  danger,
  requireReason,
  reasonLabel = 'Lý do',
  extra,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: ReactNode
  message?: ReactNode
  confirmText?: string
  danger?: boolean
  requireReason?: boolean
  reasonLabel?: string
  extra?: ReactNode
  onConfirm: (reason: string) => void | Promise<void>
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setReason('')
  }, [open])
  const ok = !requireReason || reason.trim().length > 0
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onConfirm(reason.trim())
              } finally {
                setBusy(false)
              }
            }}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      {message && <div style={{ marginBottom: 10 }}>{message}</div>}
      {requireReason && (
        <div className="k-field">
          <label htmlFor="k-confirm-reason">{reasonLabel} *</label>
          <textarea
            id="k-confirm-reason"
            className="k-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
        </div>
      )}
      {extra}
    </Modal>
  )
}
