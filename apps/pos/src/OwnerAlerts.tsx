/**
 * CR-054 (chủ dự án 05/12/2026): dải cảnh báo trên màn hình bán hàng — việc nhạy cảm thu ngân đã làm (trả hàng, hủy / sửa hóa đơn…)
 * đã báo Chủ cửa hàng và CHỈ hết khi Chủ cửa hàng bấm "Đã xem" (máy chủ chặn nhân viên tự tắt). Thu ngân chỉ dùng máy bán vẫn thấy.
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Modal, formatDateTime } from '@kiot/ui'
import { api } from './api'

interface Alert {
  id: string
  template: string
  data: Record<string, unknown>
  createdAt: string
}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const VERB: Record<string, string> = {
  RETURN: 'lập phiếu trả hàng',
  DISPOSAL: 'hoàn thành phiếu xuất hủy',
  INTERNAL_ISSUE: 'hoàn thành phiếu xuất dùng nội bộ',
  STOCKTAKE: 'cân bằng kho theo phiếu kiểm',
  CART_DISCARDED: 'in tạm tính rồi bỏ giỏ hàng',
  PAID_LESS: 'lập hóa đơn thấp hơn phiếu tạm tính đã in:',
  POINTS_MANY: 'tích điểm nhiều lần trong ngày cho khách',
}
function text(n: Alert): string {
  const d = n.data
  const who = str(d.actorName) || 'Nhân viên'
  if (n.template === 'doc.alert')
    return `${who} đã ${VERB[str(d.kind)] ?? 'làm chứng từ'} ${str(d.code)}${str(d.summary) ? ` — ${str(d.summary)}` : ''}`
  return `${who} đã ${d.action === 'REPLACE' ? 'sửa' : 'hủy'} ${str(d.code)}${str(d.reason) ? ` — Lý do: ${str(d.reason)}` : ''}`
}

export function OwnerAlerts({ online, isOwner }: { online: boolean; isOwner: boolean }) {
  const [items, setItems] = useState<Alert[]>([])
  const [open, setOpen] = useState(false)
  const load = useCallback(async () => {
    try {
      const r = await api.get<{ items: Alert[] }>(
        '/api/v1/platform/notifications',
        { unread: true, template: 'doc.cancelled,doc.alert', limit: 50 },
        { branch: false },
      )
      setItems(r.items)
    } catch {
      /* mất mạng: giữ danh sách cũ */
    }
  }, [])
  useEffect(() => {
    if (!online) return
    void load()
    const t = setInterval(() => void load(), 30_000)
    const changed = () => void load()
    window.addEventListener('k-alerts-changed', changed)
    return () => {
      clearInterval(t)
      window.removeEventListener('k-alerts-changed', changed)
    }
  }, [online, load])
  // Dải cố định ở đầu màn hình: đẩy cả màn hình bán xuống để không che nút nào.
  useEffect(() => {
    document.body.classList.toggle('p-has-alert', items.length > 0)
    return () => document.body.classList.remove('p-has-alert')
  }, [items.length])
  if (!items.length) return null
  const seen = async (ids: string[]) => {
    for (const id of ids)
      await api
        .post(`/api/v1/platform/notifications/${id}/read`, undefined, { branch: false })
        .catch(() => {})
    await load()
  }
  return (
    <>
      <button
        type="button"
        className="p-owner-alert"
        aria-label="Cảnh báo cần chủ xem"
        onClick={() => setOpen(true)}
      >
        <b>
          ⚠ CẢNH BÁO:{' '}
          {isOwner
            ? `${items.length} việc nhân viên đã làm cần Chủ cửa hàng xem`
            : `${items.length} việc của bạn đã báo Chủ cửa hàng — chỉ hết khi chủ xem`}
        </b>
        <span className="p-owner-alert__first">{text(items[0]!)}</span>
        <span className="p-owner-alert__more">Xem chi tiết</span>
      </button>
      {open && (
        <Modal open title="Cảnh báo cần Chủ cửa hàng xem" onClose={() => setOpen(false)} wide>
          <p className="k-muted">
            {isOwner
              ? 'Việc nhạy cảm do nhân viên làm. Cảnh báo còn hiện ở đây và ở trang quản lý cho đến khi bấm "Đã xem".'
              : 'Các việc này đã ghi tên bạn và báo Chủ cửa hàng. Cảnh báo chỉ hết khi Chủ cửa hàng bấm "Đã xem".'}
          </p>
          <ul className="p-owner-alert__list">
            {items.map((n) => (
              <li key={n.id}>
                <span>
                  {text(n)} · {formatDateTime(n.createdAt)}
                </span>
                {isOwner && <Button onClick={() => void seen([n.id])}>Đã xem</Button>}
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  )
}
