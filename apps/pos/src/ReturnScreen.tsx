/**
 * Màn trả hàng trên máy bán (S13, 04 C3): tìm hóa đơn của chi nhánh → nhập SL trả → (F7) thêm hàng đổi → F9 hoàn tất.
 * Tiền hoàn / chênh lệch đổi hàng do máy chủ tính (`POST /sales/returns/quote`) — màn hình chỉ hiện.
 * Khách lẻ: hoàn tiền ngay (QĐ-13). Cần mạng (trả hàng offline bị chặn — 12 §4.2).
 */
import { useEffect, useMemo, useState } from 'react'
import type { Page } from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import {
  Button,
  ErrorBanner,
  Modal,
  MoneyInput,
  QtyInput,
  errorText,
  formatDateTime,
  formatMoney,
  formatQty,
  useHotkeys,
  useToast,
} from '@kiot/ui'
import { api } from './api'
import type { Catalog, PosProduct } from './catalog'
import { ProductBox } from './ProductBox'

interface InvoiceItem {
  id: string
  code: string
  txnTime: string
  customer: { name: string } | null
  total: string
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
  }[]
  warnings: { message: string }[]
}
interface Quote {
  lines: { invoiceLineId: string | null; refundGross: string }[]
  totals: { totalReturn: string; payable: string }
  exchange: { payable: string } | null
  difference: string | null
}

export function ReturnScreen({
  catalog,
  online,
  onClose,
  onDone,
}: {
  catalog: Catalog
  online: boolean
  onClose: () => void
  onDone: (code: string) => void
}) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [found, setFound] = useState<InvoiceItem[]>([])
  const [inv, setInv] = useState<Returnable | null>(null)
  const [qtys, setQtys] = useState<Record<string, string>>({})
  const [ex, setEx] = useState<{ product: PosProduct; qty: string }[]>([])
  const [showEx, setShowEx] = useState(false)
  const [given, setGiven] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [inv?.invoice.id])

  useEffect(() => {
    if (!q.trim()) return setFound([])
    const t = setTimeout(
      () =>
        void api
          .get<Page<InvoiceItem>>('/api/v1/sales/invoices', {
            q: q.trim(),
            status: 'COMPLETED',
            from: '2000-01-01',
            limit: 20,
          })
          .then((r) => setFound(r.items))
          .catch(setErr),
      250,
    )
    return () => clearTimeout(t)
  }, [q])
  const pick = async (id: string) => {
    setErr(null)
    try {
      const r = await api.get<Returnable>(`/api/v1/sales/invoices/${id}/returnable`)
      setInv(r)
      setQtys({})
      setEx([])
    } catch (e) {
      setErr(e)
    }
  }
  const body = useMemo(() => {
    if (!inv) return null
    const lines = inv.lines
      .filter((l) => toD(qtys[l.invoiceLineId] || '0').gt(0))
      .map((l) => ({ invoiceLineId: l.invoiceLineId, qty: qtys[l.invoiceLineId]! }))
    return {
      invoiceId: inv.invoice.id,
      lines,
      ...(ex.length ? { exchange: { lines: ex.map((x) => ({ productId: x.product.id, qty: x.qty })) } } : {}),
    }
  }, [inv, qtys, ex])
  useEffect(() => {
    setQuote(null)
    if (!body?.lines.length) return
    const t = setTimeout(
      () => void api.post<Quote>('/api/v1/sales/returns/quote', body).then(setQuote).catch(setErr),
      200,
    )
    return () => clearTimeout(t)
  }, [body])
  const diff = quote ? toD(quote.difference ?? toD(quote.totals.payable).neg().toString()) : toD(0)
  const submit = async () => {
    if (!body?.lines.length || !quote || busy) return
    if (!online) return toast.error('Mất kết nối — trả hàng cần có mạng')
    setBusy(true)
    setErr(null)
    try {
      // Đổi hàng khách trả thêm: tiền khách đưa (trống = đúng số) — máy chủ tính tiền thừa.
      const pay = diff.gt(0) ? [{ method: 'CASH', amount: given || diff.toString() }] : undefined
      const send = body.exchange && pay ? { ...body, exchange: { ...body.exchange, payments: pay } } : body
      const r = await api.command<{ code: string; related?: { code: string }[] }>(
        '/api/v1/sales/returns',
        send,
        key,
      )
      onDone(r.related?.length ? `${r.code} + ${r.related[0]!.code}` : r.code)
    } catch (e) {
      setErr(e)
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  useHotkeys({
    F7: () => inv && setShowEx(true),
    F9: () => void submit(),
  })
  return (
    <Modal open wide title="Trả hàng (F9 hoàn tất · F7 đổi hàng)" onClose={onClose}>
      <ErrorBanner error={err} />
      {!inv ? (
        <>
          <input
            className="k-input"
            style={{ width: '100%' }}
            autoFocus
            aria-label="Tìm hóa đơn cần trả"
            placeholder="Mã hóa đơn, tên / SĐT khách"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && found[0] && void pick(found[0].id)}
          />
          <div className="p-cust-list" role="listbox">
            {found.map((x) => (
              <div
                key={x.id}
                role="option"
                aria-selected={false}
                className="k-suggest__item"
                onMouseDown={() => void pick(x.id)}
              >
                <b>{x.code}</b> {formatDateTime(x.txnTime)} · {x.customer?.name ?? 'Khách lẻ'} ·{' '}
                {formatMoney(x.total)}
              </div>
            ))}
          </div>
        </>
      ) : (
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
            <span>{diff.gt(0) ? 'Khách trả thêm' : 'Hoàn khách'}</span>
            <span data-testid="return-diff">{formatMoney(diff.abs().toString())}</span>
          </div>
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
            disabled={busy || !quote || !online}
            onClick={() => void submit()}
          >
            {busy ? 'Đang lập phiếu…' : 'Hoàn tất (F9)'}
          </Button>
        </>
      )}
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
