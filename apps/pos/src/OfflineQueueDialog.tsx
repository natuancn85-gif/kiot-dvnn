/**
 * Hóa đơn offline trên máy (S19): chờ gửi / đã gửi / lỗi. Hóa đơn chưa đồng bộ chỉ xem và in lại
 * (trả hàng, hủy, sửa cần hóa đơn đã lên máy chủ — OFFLINE_DOC_NOT_SYNCED).
 */
import { useEffect, useState } from 'react'
import { buildOfflineBackup, offlineBackupFileName } from '@kiot/domain-core'
import { Button, Modal, formatDateTime, formatMoney, useToast } from '@kiot/ui'
import { type QueuedInvoice, db, getMeta } from './db'
import type { PersistState } from './storage'

const STATUS: Record<QueuedInvoice['status'], string> = {
  PENDING: 'Chờ gửi',
  SENDING: 'Đang gửi',
  SENT: 'Đã gửi',
  ERROR: 'Lỗi — đã báo quản lý',
}

/**
 * TM1: lưu hóa đơn chờ gửi ra file (USB / Zalo) — máy chủ tắt lâu hoặc máy bán sắp hỏng / phải dọn. Quản lý nhập file ở
 * trang quản lý › Hóa đơn offline lỗi › "Nhập file dự phòng"; hóa đơn máy tự gửi được sau đó vẫn không bị ghi 2 lần.
 */
export async function saveOfflineBackup(deviceId: string, branchId: string | null): Promise<number> {
  const deviceCode = await getMeta('deviceCode')
  if (!deviceCode) throw new Error('Máy chưa có mã máy — chưa có hóa đơn offline để lưu')
  const pend = await db.queue.where('status').anyOf('PENDING', 'SENDING').sortBy('deviceSeq')
  if (!pend.length) return 0
  const b = buildOfflineBackup({ deviceId, deviceCode, branchId, items: pend.map((x) => x.body) })
  const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = offlineBackupFileName(b)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return pend.length
}

export function OfflineQueueDialog({
  open,
  onClose,
  onPrint,
  deviceId,
  branchId,
  persisted,
}: {
  open: boolean
  onClose: () => void
  onPrint: (id: string) => void
  deviceId: string | null
  branchId: string | null
  persisted?: PersistState
}) {
  const toast = useToast()
  const [rows, setRows] = useState<QueuedInvoice[]>([])
  useEffect(() => {
    if (open) void db.queue.orderBy('deviceSeq').reverse().limit(200).toArray().then(setRows)
  }, [open])
  const total = (q: QueuedInvoice) =>
    ((q.print as { totals?: { total?: string } } | undefined)?.totals?.total ?? '0') as string
  return (
    <Modal open={open} title="Hóa đơn offline trên máy" onClose={onClose}>
      <p className="k-muted p-small">
        Hóa đơn chưa gửi chỉ xem và in lại. Trả hàng / hủy / sửa làm được sau khi hóa đơn đã lên máy chủ.
      </p>
      {persisted === false && (
        <p className="k-alert k-alert--error p-small" role="alert">
          Trình duyệt chưa cho giữ dữ liệu bền: dọn máy / xóa lịch sử duyệt web sẽ mất hóa đơn chờ gửi. Cài
          app "Bán hàng" (nút Cài đặt trên thanh địa chỉ) và lưu file dự phòng.
        </p>
      )}
      {deviceId && rows.some((q) => q.status === 'PENDING' || q.status === 'SENDING') && (
        <p className="p-row p-small">
          <Button
            size="sm"
            onClick={async () => {
              try {
                const n = await saveOfflineBackup(deviceId, branchId)
                toast.success(
                  n
                    ? `Đã lưu ${n} hóa đơn chờ gửi ra file — chép vào USB / gửi Zalo cho quản lý để cất`
                    : 'Không còn hóa đơn chờ gửi',
                )
              } catch (e) {
                toast.error(e)
              }
            }}
          >
            Lưu file dự phòng
          </Button>
          <span className="k-muted">
            Máy chủ tắt lâu / máy này sắp hỏng: lưu file, quản lý nhập ở trang quản lý › Hóa đơn offline lỗi.
          </span>
        </p>
      )}
      <table className="k-table" aria-label="Hóa đơn offline">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Giờ bán</th>
            <th style={{ textAlign: 'right' }}>Tổng</th>
            <th>Trạng thái</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => (
            <tr key={q.id}>
              <td>{q.code}</td>
              <td>{formatDateTime(q.createdAt)}</td>
              <td style={{ textAlign: 'right' }}>{formatMoney(total(q))}</td>
              <td>
                {STATUS[q.status]}
                {q.status === 'ERROR' && q.lastError ? (
                  <div className="k-muted p-small">{q.lastError}</div>
                ) : null}
                {q.status === 'SENT' && q.warnings?.length ? (
                  <div className="k-muted p-small">{q.warnings.join(' · ')}</div>
                ) : null}
              </td>
              <td>
                <Button size="sm" onClick={() => onPrint(q.id)}>
                  In lại
                </Button>
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={5} className="k-muted">
                Chưa có hóa đơn offline.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Modal>
  )
}
