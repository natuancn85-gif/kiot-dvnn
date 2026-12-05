/**
 * Ca làm việc trên máy bán (S16; 04 C5): mở ca (tiền đầu ca, cần mạng), xem tổng ca, kết ca (đếm tiền theo mệnh giá,
 * chênh lệch, lý do khi vượt ngưỡng) → in phiếu bàn giao ca. Chi nhánh bắt kết ca → chưa mở ca thì không bán được.
 */
import { useCallback, useEffect, useState } from 'react'
import { SHIFT_REASON_MIN } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { Button, ErrorBanner, Modal, MoneyInput, formatDateTime, formatMoney, useToast } from '@kiot/ui'
import { api } from './api'
import { METHOD_LABEL } from './PayDialog'
import { printShiftDoc } from './print'

export interface ShiftDto {
  id: string
  code: string
  userName: string
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  openingCash: string
  expectedCash: string
  actualCash: string | null
  difference: string | null
  differenceReason: string | null
  note: string | null
  cashIn: string
  cashOut: string
  invoiceCount: number
  invoiceTotal: string
  invoiceDebt: string
  returnCount: number
  returnTotal: string
  totals: { kind: string; method: string; amount: string }[]
  cashCounts: { denomination: number; count: number }[]
  cancelledAfterClose: { docType: string; code: string; at: string }[]
  diffThreshold: string
}
interface Current {
  required: boolean
  shift: ShiftDto | null
}

/** Mệnh giá tiền Việt Nam đang lưu hành (đếm két cuối ca). */
export const DENOMINATIONS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500] as const
const KIND: Record<string, string> = {
  SALE: 'Bán hàng',
  RETURN: 'Trả hàng',
  RECEIPT: 'Thu khác',
  PAYMENT: 'Chi',
}

/** Σ mệnh giá × số tờ (chuỗi số nguyên đồng). */
export function countedTotal(counts: Record<number, string>): string {
  return DENOMINATIONS.reduce((t, d) => t.plus(toD(d).times(counts[d] || '0')), toD(0)).toString()
}

export function useShift(enabled: boolean) {
  const [cur, setCur] = useState<Current | null>(null)
  const refresh = useCallback(async () => {
    if (!enabled) return
    try {
      setCur(await api.get<Current>('/api/v1/sales/shifts/current'))
    } catch {
      /* mất mạng → giữ trạng thái cũ */
    }
  }, [enabled])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return { cur, refresh }
}

export function OpenShiftDialog({
  open,
  required,
  onOpened,
  onClose,
}: {
  open: boolean
  required: boolean
  onOpened: (s: ShiftDto) => void
  onClose: () => void
}) {
  const [cash, setCash] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  return (
    <Modal
      open={open}
      title="Mở ca làm việc"
      onClose={() => !required && onClose()}
      footer={
        <>
          {!required && <Button onClick={onClose}>Bỏ qua</Button>}
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                const s = await api.command<ShiftDto>(
                  '/api/v1/sales/shifts/open',
                  { openingCash: cash || '0' },
                  key,
                )
                setKey(crypto.randomUUID())
                setCash('')
                onOpened(s)
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Mở ca
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      {required && <p>Chi nhánh yêu cầu mở ca trước khi bán. Đếm tiền trong két và nhập tiền đầu ca.</p>}
      <div className="k-field">
        <label htmlFor="opening-cash">Tiền mặt đầu ca</label>
        <MoneyInput
          id="opening-cash"
          aria-label="Tiền mặt đầu ca"
          value={cash}
          onChange={setCash}
          autoFocus
        />
      </div>
    </Modal>
  )
}

export function CloseShiftDialog({
  shift,
  shop,
  onClose,
  onClosed,
}: {
  shift: ShiftDto | null
  shop: { branchName: string; address?: string | null; phone?: string | null }
  onClose: () => void
  onClosed: (s: ShiftDto) => void
}) {
  const toast = useToast()
  const [live, setLive] = useState<ShiftDto | null>(shift)
  const [counts, setCounts] = useState<Record<number, string>>({})
  const [actual, setActual] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setLive(shift)
    setCounts({})
    setActual('')
    setReason('')
    setErr(null)
    if (shift)
      void api
        .get<ShiftDto>(`/api/v1/sales/shifts/${shift.id}/summary`)
        .then(setLive)
        .catch(() => {})
  }, [shift])
  if (!shift || !live) return null
  const counted = countedTotal(counts)
  const hasCounts = Object.values(counts).some((v) => v && v !== '0')
  const actualCash = hasCounts ? counted : actual
  const diff = actualCash === '' ? null : toD(actualCash).minus(live.expectedCash)
  // Lệch bao nhiêu cũng phải giải trình (chủ dự án 05/12) — máy chủ kiểm lại cùng quy tắc.
  const needReason = !!diff && !diff.isZero()
  const reasonShort = needReason && reason.trim().length < SHIFT_REASON_MIN
  return (
    <Modal
      open
      wide
      title={`Kết ca ${live.code}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => void printShiftDoc(shop, live)}>In tạm</Button>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || actualCash === '' || reasonShort}
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                const s = await api.post<ShiftDto>(`/api/v1/sales/shifts/${live.id}/close`, {
                  ...(hasCounts
                    ? {
                        cashCounts: DENOMINATIONS.filter((d) => counts[d] && counts[d] !== '0').map((d) => ({
                          denomination: d,
                          count: Number.parseInt(counts[d]!, 10),
                        })),
                      }
                    : { actualCash }),
                  ...(reason.trim() ? { differenceReason: reason.trim() } : {}),
                  ...(note.trim() ? { note: note.trim() } : {}),
                })
                toast.success(`Đã kết ca ${s.code}`)
                void printShiftDoc(shop, s).catch(() => toast.error('In phiếu bàn giao ca lỗi'))
                onClosed(s)
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Kết ca và in phiếu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="p-shift">
        <div>
          <div className="p-row">
            <span>Mở ca</span>
            <span>{formatDateTime(live.openedAt)}</span>
          </div>
          <div className="p-row">
            <span>Số hóa đơn / doanh thu</span>
            <span>
              {live.invoiceCount} · {formatMoney(live.invoiceTotal)}
            </span>
          </div>
          {live.returnCount > 0 && (
            <div className="p-row">
              <span>Trả hàng ({live.returnCount} phiếu)</span>
              <span>{formatMoney(live.returnTotal)}</span>
            </div>
          )}
          <table className="k-table p-small" aria-label="Tổng theo phương thức">
            <tbody>
              {live.totals.map((t) => (
                <tr key={t.kind + t.method}>
                  <td>{KIND[t.kind] ?? t.kind}</td>
                  <td>{(METHOD_LABEL as Record<string, string>)[t.method] ?? t.method}</td>
                  <td className="k-num">{formatMoney(t.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="p-row">
            <span>Tiền đầu ca</span>
            <span>{formatMoney(live.openingCash)}</span>
          </div>
          <div className="p-row">
            <span>+ Thu tiền mặt</span>
            <span>{formatMoney(live.cashIn)}</span>
          </div>
          <div className="p-row">
            <span>− Chi tiền mặt</span>
            <span>{formatMoney(live.cashOut)}</span>
          </div>
          <div className="p-row p-big">
            <span>Tiền mặt dự kiến</span>
            <b data-testid="expected-cash">{formatMoney(live.expectedCash)}</b>
          </div>
        </div>
        <div>
          <table className="k-table p-small" aria-label="Đếm tiền theo mệnh giá">
            <thead>
              <tr>
                <th>Mệnh giá</th>
                <th className="k-num">Số tờ</th>
                <th className="k-num">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {DENOMINATIONS.map((d) => (
                <tr key={d}>
                  <td>{formatMoney(String(d))}</td>
                  <td>
                    <MoneyInput
                      aria-label={`Số tờ ${d}`}
                      value={counts[d] ?? ''}
                      onChange={(v) => setCounts((c) => ({ ...c, [d]: v }))}
                    />
                  </td>
                  <td className="k-num">
                    {formatMoney(
                      toD(d)
                        .times(counts[d] || '0')
                        .toString(),
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="k-field">
            <label htmlFor="actual-cash">Tiền mặt thực tế{hasCounts ? ' (theo đếm)' : ''}</label>
            <MoneyInput
              id="actual-cash"
              aria-label="Tiền mặt thực tế"
              value={actualCash}
              disabled={hasCounts}
              onChange={setActual}
            />
          </div>
          {diff && (
            <div className={'p-row p-big' + (diff.isZero() ? '' : ' p-warn')}>
              <span>Chênh lệch</span>
              <b data-testid="difference">{formatMoney(diff.toString())}</b>
            </div>
          )}
          {needReason && (
            <div className="k-field">
              <label htmlFor="diff-reason">Lý do chênh lệch (bắt buộc)</label>
              <input
                id="diff-reason"
                className="k-input"
                placeholder="Vd. thối nhầm cho khách, quên ghi phiếu chi…"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              {reasonShort && <small className="k-muted">Ghi ít nhất {SHIFT_REASON_MIN} ký tự</small>}
            </div>
          )}
          <div className="k-field">
            <label htmlFor="shift-note">Ghi chú bàn giao</label>
            <input
              id="shift-note"
              className="k-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
      </div>
    </Modal>
  )
}
