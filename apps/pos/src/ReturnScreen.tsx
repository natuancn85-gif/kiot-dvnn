/**
 * Màn trả hàng trên máy bán (S13, 04 C3): tìm hóa đơn của chi nhánh → nhập SL trả → (F7) thêm hàng đổi → F9 hoàn tất.
 * Tiền hoàn / chênh lệch đổi hàng do máy chủ tính (`POST /sales/returns/quote`) — màn hình chỉ hiện.
 * Khách lẻ: hoàn tiền ngay (QĐ-13). Cần mạng (trả hàng offline bị chặn — 12 §4.2).
 * KV-016 (đối chiếu KiotViet): mở ra là danh sách hóa đơn 1 tháng gần nhất + bộ lọc (mã HĐ, khách / SĐT, mã / tên hàng,
 * khoảng ngày); nút "Trả nhanh" trả hàng không cần hóa đơn (chọn hàng + giá trả, khách tùy chọn).
 */
import { useEffect, useMemo, useState } from 'react'
import type { Page } from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import {
  DateInput,
  Button,
  ErrorBanner,
  Modal,
  MoneyInput,
  PriceInput,
  QtyInput,
  errorText,
  formatDateTime,
  formatMoney,
  formatQty,
  useHotkeys,
  useToast,
} from '@kiot/ui'
import { api } from './api'
import type { Catalog, PosCustomer, PosProduct } from './catalog'
import { ProductBox } from './ProductBox'
import { todayVN } from './PosMenu'

const daysAgo = (today: string, n: number) => {
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

interface InvoiceItem {
  id: string
  code: string
  txnTime: string
  customer: { name: string } | null
  total: string
  soldByName: string | null
}
interface Returnable {
  invoice: { id: string; code: string; txnTime: string; customer: { name: string } | null }
  lines: {
    invoiceLineId: string
    code: string
    name: string
    unitName: string
    qty: string
    remaining: string
    /** CR-035: serial đã bán ở dòng, chưa trả. */
    soldSerials?: string[]
  }[]
  warnings: { message: string }[]
}
interface Quote {
  lines: { invoiceLineId: string | null; refundGross: string }[]
  totals: { totalReturn: string; payable: string }
  exchange: { payable: string } | null
  difference: string | null
  /** CR-057: tiền tối đa được chi ra (khách còn nợ → trừ nợ trước). */
  maxCashRefund?: string
  warnings?: { code: string; message: string }[]
}

export function ReturnScreen({
  catalog,
  online,
  canQuick = true,
  onClose,
  onDone,
}: {
  catalog: Catalog
  online: boolean
  /** Quyền "Trả hàng không theo hóa đơn" (CR-047) — không có thì ẩn nút Trả nhanh. */
  canQuick?: boolean
  onClose: () => void
  onDone: (code: string) => void
}) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [prodQ, setProdQ] = useState('')
  const [from, setFrom] = useState(() => daysAgo(todayVN(), 30))
  const [to, setTo] = useState(() => todayVN())
  const [found, setFound] = useState<InvoiceItem[]>([])
  const [loading, setLoading] = useState(false)
  const [inv, setInv] = useState<Returnable | null>(null)
  // Trả nhanh (không theo hóa đơn).
  const [quick, setQuick] = useState(false)
  const [ql, setQl] = useState<{ product: PosProduct; qty: string; unitPrice: string }[]>([])
  const [qCust, setQCust] = useState<PosCustomer | null>(null)
  const [custQ, setCustQ] = useState('')
  const [qtys, setQtys] = useState<Record<string, string>>({})
  /** CR-035: serial chọn trả theo dòng hóa đơn. */
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [ex, setEx] = useState<{ product: PosProduct; qty: string }[]>([])
  const [showEx, setShowEx] = useState(false)
  const [given, setGiven] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [inv?.invoice.id, quick])

  useEffect(() => {
    if (inv || quick) return
    setLoading(true)
    const t = setTimeout(
      () =>
        void api
          .get<Page<InvoiceItem>>('/api/v1/sales/invoices', {
            ...(q.trim() ? { q: q.trim() } : {}),
            ...(prodQ.trim() ? { product: prodQ.trim() } : {}),
            status: 'COMPLETED',
            // Gõ đúng mã hóa đơn cũ hơn khoảng ngày → vẫn tìm được.
            ...(q.trim() && /^HD/i.test(q.trim()) ? {} : { from, to }),
            limit: 50,
          })
          .then((r) => setFound(r.items))
          .catch(setErr)
          .finally(() => setLoading(false)),
      250,
    )
    return () => clearTimeout(t)
  }, [q, prodQ, from, to, inv, quick])
  const pick = async (id: string) => {
    setErr(null)
    try {
      const r = await api.get<Returnable>(`/api/v1/sales/invoices/${id}/returnable`)
      setInv(r)
      setQtys({})
      setPicked({})
      setEx([])
    } catch (e) {
      setErr(e)
    }
  }
  const body = useMemo(() => {
    if (quick) {
      const lines = ql
        .filter((l) => toD(l.qty || '0').gt(0))
        .map((l) => ({ productId: l.product.id, qty: l.qty, unitPrice: l.unitPrice || '0' }))
      return {
        lines,
        ...(qCust ? { customerId: qCust.id } : {}),
        ...(ex.length
          ? { exchange: { lines: ex.map((x) => ({ productId: x.product.id, qty: x.qty })) } }
          : {}),
      }
    }
    if (!inv) return null
    const lines = inv.lines
      .filter((l) => toD(qtys[l.invoiceLineId] || '0').gt(0))
      .map((l) => ({
        invoiceLineId: l.invoiceLineId,
        qty: qtys[l.invoiceLineId]!,
        ...(picked[l.invoiceLineId]?.length ? { serials: picked[l.invoiceLineId] } : {}),
      }))
    return {
      invoiceId: inv.invoice.id,
      lines,
      ...(ex.length ? { exchange: { lines: ex.map((x) => ({ productId: x.product.id, qty: x.qty })) } } : {}),
    }
  }, [inv, qtys, picked, ex, quick, ql, qCust])
  // CR-044 (thử 100 lần T8): F9 bấm lúc đang tính lại tiền hoàn (nội dung vừa đổi, báo giá chưa về) từng bị bỏ im lặng
  // → nhớ lệnh "chờ hoàn tất" và tự gửi khi báo giá về; báo giá của nội dung cũ về muộn thì bỏ.
  const [pending, setPending] = useState(false)
  useEffect(() => {
    setQuote(null)
    if (!body?.lines.length) return
    let live = true
    const t = setTimeout(
      () =>
        void api
          .post<Quote>('/api/v1/sales/returns/quote', body)
          .then((r) => live && setQuote(r))
          .catch((e) => {
            if (!live) return
            setPending(false)
            setErr(e)
          }),
      200,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [body])
  const diff = quote ? toD(quote.difference ?? toD(quote.totals.payable).neg().toString()) : toD(0)
  // CR-057: số thật sự chi ra cho khách (khách còn nợ → phần còn lại trừ vào nợ).
  const cashOut =
    diff.gt(0) || !quote?.maxCashRefund || toD(quote.maxCashRefund).gt(diff.abs())
      ? diff.abs()
      : toD(quote.maxCashRefund)
  const submit = async () => {
    if (busy) return
    if (!body?.lines.length) return toast.error('Nhập số lượng hàng trả trước khi hoàn tất')
    if (!online) return toast.error('Mất kết nối — trả hàng cần có mạng')
    if (!quote) return setPending(true) // đang tính tiền hoàn → gửi ngay khi có số
    setPending(false)
    setBusy(true)
    setErr(null)
    try {
      // Đổi hàng khách trả thêm: tiền khách đưa (trống = đúng số) — máy chủ tính tiền thừa.
      const pay = diff.gt(0) ? [{ method: 'CASH', amount: given || diff.toString() }] : undefined
      const send = body.exchange && pay ? { ...body, exchange: { ...body.exchange, payments: pay } } : body
      const r = await api.command<{
        code: string
        related?: { code: string }[]
        warnings?: { code: string; message: string }[]
      }>('/api/v1/sales/returns', send, key)
      for (const w of r.warnings ?? [])
        if (w.code === 'SURCHARGE_REFUNDED' || w.code === 'NON_CASH_NOT_REFUNDED') toast.error(w.message)
      // CR-054: phiếu trả báo Chủ cửa hàng → dải cảnh báo trên máy bán hiện ngay.
      window.dispatchEvent(new Event('k-alerts-changed'))
      onDone(r.related?.length ? `${r.code} + ${r.related[0]!.code}` : r.code)
    } catch (e) {
      setErr(e)
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (pending && quote) void submit()
  }, [pending, quote])
  useHotkeys({
    F7: () => (inv || quick) && setShowEx(true),
    F9: () => void submit(),
  })
  const returnTail = () => (
    <>
      {ex.length > 0 && (
        <>
          <h4>Hàng đổi (mua mới)</h4>
          <table className="k-table">
            <tbody>
              {ex.map((x, i) => (
                <tr key={x.product.id}>
                  <td>{x.product.code}</td>
                  <td>{x.product.fullName}</td>
                  <td className="k-num">
                    <QtyInput
                      aria-label={`SL đổi dòng ${i + 1}`}
                      value={x.qty}
                      onChange={(v) => setEx((y) => y.map((z, j) => (j === i ? { ...z, qty: v } : z)))}
                      style={{ width: 80 }}
                    />
                  </td>
                  <td>
                    <button
                      className="p-del"
                      aria-label={`Bỏ hàng đổi ${i + 1}`}
                      onClick={() => setEx((y) => y.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="p-row">
        <Button onClick={() => setShowEx(true)}>+ Hàng đổi (F7)</Button>
        <span>
          Tiền hàng trả <b>{formatMoney(quote?.totals.totalReturn ?? '0')}</b>
        </span>
      </div>
      {quote?.exchange && (
        <div className="p-row">
          <span>Tiền hàng mua mới</span>
          <b>{formatMoney(quote.exchange.payable)}</b>
        </div>
      )}
      <div className="p-row p-row--big">
        <span>{diff.gt(0) ? 'Khách trả thêm' : 'Hoàn khách (tiền mặt)'}</span>
        <span data-testid="return-diff">{formatMoney(cashOut.toString())}</span>
      </div>
      {!diff.gt(0) && cashOut.lt(diff.abs()) && (
        <div className="p-row p-small">
          <span>Khách đang còn nợ — trừ vào nợ</span>
          <b>{formatMoney(diff.abs().minus(cashOut).toString())}</b>
        </div>
      )}
      {quote?.warnings?.map((w) => (
        <div key={w.code} className="p-row p-small" role="alert">
          ⚠ {w.message}
        </div>
      ))}
      {diff.gt(0) && (
        <div className="p-row">
          <span>Khách đưa</span>
          <MoneyInput
            aria-label="Khách đưa"
            value={given}
            placeholder={formatMoney(diff.toString())}
            onChange={setGiven}
            style={{ width: 140 }}
          />
        </div>
      )}
      <Button
        variant="primary"
        className="p-pay__btn"
        disabled={busy || pending || !body?.lines.length || !online}
        onClick={() => void submit()}
      >
        {busy ? 'Đang lập phiếu…' : pending ? 'Đang tính tiền hoàn…' : 'Hoàn tất (F9)'}
      </Button>
    </>
  )
  return (
    <Modal open wide title="Trả hàng (F9 hoàn tất · F7 đổi hàng)" onClose={onClose}>
      <ErrorBanner error={err} />
      {!inv && !quick ? (
        <>
          <div className="p-ret-filter">
            <input
              className="k-input"
              autoFocus
              aria-label="Tìm hóa đơn cần trả"
              placeholder="Mã hóa đơn, tên / SĐT khách"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                // Gõ đúng mã hóa đơn → chọn đúng hóa đơn đó (danh sách có thể chưa kịp lọc xong).
                const hit = found.find((x) => x.code.toUpperCase() === q.trim().toUpperCase()) ?? found[0]
                if (hit) void pick(hit.id)
              }}
            />
            <input
              className="k-input"
              aria-label="Lọc theo hàng"
              placeholder="Mã / tên hàng"
              value={prodQ}
              onChange={(e) => setProdQ(e.target.value)}
            />
            <DateInput aria-label="Từ ngày" value={from} max={to} onChange={(v) => v && setFrom(v)} />
            <DateInput
              aria-label="Đến ngày"
              value={to}
              min={from}
              max={todayVN()}
              onChange={(v) => v && setTo(v)}
            />
            {canQuick && (
              <Button
                onClick={() => {
                  setQuick(true)
                  setQl([])
                  setEx([])
                  setQCust(null)
                }}
              >
                Trả nhanh
              </Button>
            )}
          </div>
          <div className="p-ret-list">
            <table className="k-table">
              <thead>
                <tr>
                  <th>Mã hóa đơn</th>
                  <th>Thời gian</th>
                  <th>Nhân viên</th>
                  <th>Khách hàng</th>
                  <th className="k-num">Tổng cộng</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {found.map((x) => (
                  <tr key={x.id} className="p-ret-row" onDoubleClick={() => void pick(x.id)}>
                    <td>
                      <b>{x.code}</b>
                    </td>
                    <td>{formatDateTime(x.txnTime)}</td>
                    <td>{x.soldByName ?? ''}</td>
                    <td>{x.customer?.name ?? 'Khách lẻ'}</td>
                    <td className="k-num">{formatMoney(x.total)}</td>
                    <td>
                      <Button size="sm" onClick={() => void pick(x.id)} aria-label={`Chọn ${x.code}`}>
                        Chọn
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!found.length && (
              <div className="k-muted p-small">{loading ? 'Đang tìm…' : 'Không có hóa đơn phù hợp'}</div>
            )}
          </div>
        </>
      ) : quick ? (
        <>
          <p>
            <b>Trả nhanh</b> — không theo hóa đơn.{' '}
            <Button size="sm" onClick={() => setQuick(false)}>
              Chọn hóa đơn
            </Button>
          </p>
          <div className="p-row">
            <span>Khách hàng</span>
            {qCust ? (
              <span>
                {qCust.name} {qCust.phone ? `· ${qCust.phone}` : ''}{' '}
                <Button size="sm" onClick={() => setQCust(null)}>
                  Khách lẻ
                </Button>
              </span>
            ) : (
              <span className="k-suggest">
                <input
                  className="k-input"
                  aria-label="Khách trả hàng"
                  placeholder="Khách lẻ — gõ tên / SĐT để chọn"
                  value={custQ}
                  onChange={(e) => setCustQ(e.target.value)}
                />
                {custQ.trim() && (
                  <div className="k-suggest__list">
                    {catalog.searchCustomers(custQ, 8).map((c) => (
                      <div
                        key={c.id}
                        className="k-suggest__item"
                        onMouseDown={() => {
                          setQCust(c)
                          setCustQ('')
                        }}
                      >
                        {c.name} {c.phone ? `· ${c.phone}` : ''}
                      </div>
                    ))}
                  </div>
                )}
              </span>
            )}
          </div>
          <ProductBox
            id="p-quick-search"
            catalog={catalog}
            priceOf={(p) => catalog.price(p.id, 'GENERAL') ?? p.basePrice}
            onPick={(p) =>
              setQl((x) =>
                x.some((y) => y.product.id === p.id)
                  ? x.map((y) =>
                      y.product.id === p.id
                        ? {
                            ...y,
                            qty: toD(y.qty || '0')
                              .plus(1)
                              .toString(),
                          }
                        : y,
                    )
                  : [
                      ...x,
                      { product: p, qty: '1', unitPrice: catalog.price(p.id, 'GENERAL') ?? p.basePrice },
                    ],
              )
            }
            onNotFound={(t) => toast.error(`Không tìm thấy hàng "${t}"`)}
            pinned={[]}
            onTogglePin={() => {}}
          />
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Tên hàng</th>
                <th className="k-num">SL trả</th>
                <th className="k-num">Giá trả</th>
                <th className="k-num">Tiền hoàn</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ql.map((l, i) => (
                <tr key={l.product.id}>
                  <td>{l.product.code}</td>
                  <td>{l.product.fullName}</td>
                  <td className="k-num">
                    <QtyInput
                      aria-label={`SL trả nhanh dòng ${i + 1}`}
                      value={l.qty}
                      onChange={(v) => setQl((y) => y.map((z, j) => (j === i ? { ...z, qty: v } : z)))}
                      style={{ width: 80 }}
                    />
                  </td>
                  <td className="k-num">
                    <PriceInput
                      aria-label={`Giá trả dòng ${i + 1}`}
                      value={l.unitPrice}
                      onChange={(v) => setQl((y) => y.map((z, j) => (j === i ? { ...z, unitPrice: v } : z)))}
                      style={{ width: 110 }}
                    />
                  </td>
                  <td className="k-num">{formatMoney(quote?.lines[i]?.refundGross ?? '')}</td>
                  <td>
                    <button
                      className="p-del"
                      aria-label={`Bỏ dòng trả ${i + 1}`}
                      onClick={() => setQl((y) => y.filter((_, j) => j !== i))}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {returnTail()}
        </>
      ) : inv ? (
        <>
          <p>
            Hóa đơn <b>{inv.invoice.code}</b> · {formatDateTime(inv.invoice.txnTime)} ·{' '}
            {inv.invoice.customer?.name ?? 'Khách lẻ'}{' '}
            <Button size="sm" onClick={() => setInv(null)}>
              Hóa đơn khác
            </Button>
          </p>
          {inv.warnings.map((w) => (
            <div key={w.message} className="k-alert k-alert--info">
              {w.message}
            </div>
          ))}
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Tên hàng</th>
                <th className="k-num">Còn trả</th>
                <th className="k-num">SL trả</th>
                <th className="k-num">Tiền hoàn</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l, i) => (
                <tr key={l.invoiceLineId}>
                  <td>{l.code}</td>
                  <td>
                    {l.name} <span className="k-muted">({l.unitName})</span>
                    {!!l.soldSerials?.length && (
                      <div className="p-serials" data-serials>
                        {l.soldSerials.map((x) => {
                          const on = (picked[l.invoiceLineId] ?? []).includes(x)
                          return (
                            <label key={x} className="p-chip">
                              <input
                                type="checkbox"
                                aria-label={`Trả serial ${x}`}
                                checked={on}
                                onChange={() => {
                                  const cur = picked[l.invoiceLineId] ?? []
                                  const next = on ? cur.filter((y) => y !== x) : [...cur, x]
                                  setPicked((p) => ({ ...p, [l.invoiceLineId]: next }))
                                  // Chọn serial → SL trả = số serial (đơn vị cơ bản, như khi bán).
                                  setQtys((q) => ({
                                    ...q,
                                    [l.invoiceLineId]: next.length ? String(next.length) : '',
                                  }))
                                }}
                              />
                              {x}
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </td>
                  <td className="k-num">{formatQty(l.remaining)}</td>
                  <td className="k-num">
                    <QtyInput
                      aria-label={`SL trả dòng ${i + 1}`}
                      autoFocus={i === 0}
                      disabled={l.remaining === '0'}
                      value={qtys[l.invoiceLineId] ?? ''}
                      onChange={(v) => setQtys((x) => ({ ...x, [l.invoiceLineId]: v }))}
                      style={{ width: 80 }}
                    />
                  </td>
                  <td className="k-num">
                    {formatMoney(
                      quote?.lines.find((x) => x.invoiceLineId === l.invoiceLineId)?.refundGross ?? '',
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {returnTail()}
        </>
      ) : null}
      {showEx && (
        <div className="p-ex">
          <ProductBox
            id="p-ex-search"
            catalog={catalog}
            priceOf={(p) => catalog.price(p.id, 'GENERAL') ?? p.basePrice}
            onPick={(p) => {
              setEx((x) =>
                x.some((y) => y.product.id === p.id)
                  ? x.map((y) => (y.product.id === p.id ? { ...y, qty: toD(y.qty).plus(1).toString() } : y))
                  : [...x, { product: p, qty: '1' }],
              )
            }}
            onNotFound={(t) => toast.error(`Không tìm thấy hàng "${t}"`)}
            pinned={[]}
            onTogglePin={() => {}}
          />
          <Button size="sm" onClick={() => setShowEx(false)}>
            Xong
          </Button>
        </div>
      )}
    </Modal>
  )
}
