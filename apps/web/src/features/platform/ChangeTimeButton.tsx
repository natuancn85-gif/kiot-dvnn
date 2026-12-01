/**
 * Đổi thời gian giao dịch (S18 — QĐ-02): chỉ Chủ cửa hàng. Bấm "Xem trước" → biết sẽ tính lại bao nhiêu dòng sổ kho,
 * tính ngay hay chạy nền, chứng từ / chi nhánh bị ảnh hưởng; rồi mới "Đổi thời gian". Giờ nhập theo giờ Việt Nam (UTC+7).
 */
import { useMemo, useState } from 'react'
import { Button, ErrorBanner, Modal, TextField, formatDateTime, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

export type TimeChangeDocType = 'PN' | 'THN' | 'HD' | 'TH' | 'XH' | 'XD'

interface TimeChangeInfo {
  docType: string
  docId: string
  code: string
  oldTime: string
  newTime: string
  rows: number
  background: boolean
  changedDocs: { docType: string; docId: string; code: string }[]
  propagatedBranches: string[]
}

const VN = 7 * 3600_000
/** ISO → "YYYY-MM-DDTHH:mm:ss" theo giờ Việt Nam. */
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + VN).toISOString().slice(0, 19)
/** "YYYY-MM-DDTHH:mm[:ss]" giờ Việt Nam → ISO. */
const fromLocal = (v: string) => new Date(`${v.length === 16 ? `${v}:00` : v}+07:00`).toISOString()

export function ChangeTimeButton({
  docType,
  docId,
  code,
  txnTime,
  onChanged,
}: {
  docType: TimeChangeDocType
  docId: string
  code: string
  txnTime: string
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<TimeChangeInfo | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open, value])
  if (!s.me?.user.isOwner) return null
  const body = () => ({ docType, docId, newTime: fromLocal(value), ...(reason.trim() ? { reason } : {}) })
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button
        onClick={() => {
          setValue(toLocal(txnTime))
          setReason('')
          setPreview(null)
          setErr(null)
          setOpen(true)
        }}
      >
        Đổi thời gian
      </Button>
      <Modal
        open={open}
        title={`Đổi thời gian ${code}`}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Bỏ qua</Button>
            <Button
              disabled={busy || !value}
              onClick={() =>
                run(async () =>
                  setPreview(await api.post<TimeChangeInfo>('/api/v1/platform/txn-time/preview', body())),
                )
              }
            >
              Xem trước
            </Button>
            <Button
              variant="primary"
              disabled={busy || !preview}
              onClick={() =>
                run(async () => {
                  const r = await api.command<TimeChangeInfo>('/api/v1/platform/txn-time/change', body(), key)
                  toast.success(
                    r.background
                      ? 'Đã đổi thời gian — giá vốn đang được tính lại (chạy nền)'
                      : 'Đã đổi thời gian và tính lại giá vốn',
                  )
                  setOpen(false)
                  onChanged()
                })
              }
            >
              Đổi thời gian
            </Button>
          </>
        }
      >
        <ErrorBanner error={err} />
        <p className="k-muted" style={{ marginTop: 0 }}>
          Thời gian hiện tại: {formatDateTime(txnTime)}. Đổi giờ sẽ dời số liệu sang ngày mới và tính lại giá
          vốn từ thời điểm sớm hơn.
        </p>
        <TextField
          label="Thời gian mới (giờ Việt Nam)"
          type="datetime-local"
          step="1"
          value={value}
          onChange={(v) => {
            setValue(v)
            setPreview(null)
          }}
        />
        <TextField label="Lý do (không bắt buộc)" value={reason} onChange={setReason} maxLength={500} />
        {preview && (
          <div className="k-card" style={{ padding: 12, marginTop: 8 }} data-testid="time-change-preview">
            <div>
              Sẽ tính lại <b>{preview.rows}</b> dòng sổ kho —{' '}
              {preview.background
                ? 'nhiều, sẽ chạy nền (báo cáo tạm hiện "đang tính lại giá vốn")'
                : 'tính ngay'}
              .
            </div>
            {preview.changedDocs.length > 0 && (
              <div>Chứng từ đổi giá vốn: {preview.changedDocs.map((d) => d.code).join(', ')}</div>
            )}
            {preview.propagatedBranches.length > 0 && (
              <div>Ảnh hưởng thêm {preview.propagatedBranches.length} chi nhánh nhận hàng chuyển.</div>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}
