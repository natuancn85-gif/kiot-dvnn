/**
 * Phiếu kiểm kho (S14, 03 B4a). Phiếu tạm: quét / tìm hàng để đếm (cộng thêm hoặc ghi đè), sửa số thực tế từng dòng,
 * nút Khớp (= số phần mềm), thêm cả nhóm hàng, giá vốn đầu kỳ; mỗi lần nhập số lưu ngay kèm tồn lúc đếm.
 * Hoàn thành: báo dòng có chứng từ xen ngang (giữ số lệch hoặc "đếm lại"), dòng trống (coi là 0 / bỏ), kiểm toàn bộ kho.
 * Đã cân bằng: chỉ xem, hủy (ghi đảo số lệch tại lúc hủy), sao chép.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { PostResultDto, ProductLookupDto } from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  ErrorBanner,
  Modal,
  PageHeader,
  PriceInput,
  QtyInput,
  SearchSuggest,
  Tabs,
  formatDateTime,
  formatMoney,
  formatQty,
  stocktakePrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { useSession } from '../../lib/session'
import { flattenCategories, loadCategories } from '../catalog/shared'
import { stocktakeStatus } from './StocktakesPage'
import { DOC_TYPES, type InterleavedInfo, type StocktakeDetail, type StocktakeLine } from './types'

type Tab = 'all' | 'match' | 'up' | 'down' | 'blank' | 'inter'
const ST = (id: string) => `/api/v1/inventory/stocktakes/${id}`

const tabOf = (l: StocktakeLine): Tab[] => {
  const t: Tab[] = ['all']
  if (l.actualQty === null) t.push('blank')
  else if (l.diffQty !== null) {
    const d = toD(l.diffQty)
    t.push(d.isZero() ? 'match' : d.gt(0) ? 'up' : 'down')
  }
  if (
    l.hasInterleavedDocs ||
    (l.actualQty !== null && l.currentQty !== null && l.currentQty !== l.snapshotQty)
  )
    t.push('inter')
  return t
}

function CompleteDialog({
  d,
  open,
  onClose,
  onDone,
}: {
  d: StocktakeDetail
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const toast = useToast()
  const [info, setInfo] = useState<InterleavedInfo | null>(null)
  const [countAll, setCountAll] = useState(false)
  const [blank, setBlank] = useState<'ZERO' | 'DROP'>('DROP')
  const [recount, setRecount] = useState<string[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open, d.draftRev])
  useEffect(() => {
    if (!open) return
    setInfo(null)
    setRecount([])
    setErr(null)
    void api
      .get<InterleavedInfo>(`${ST(d.id)}/interleaved`)
      .then(setInfo)
      .catch(setErr)
  }, [open, d.id])
  if (!open) return null
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api.command<PostResultDto>(
        `${ST(d.id)}/complete`,
        {
          countAll,
          ...(info?.blankCount ? { blankLines: blank } : {}),
          ...(recount.length ? { recountLineIds: recount } : {}),
        },
        key,
      )
      toast.success(`Đã cân bằng kho ${r.code}`)
      onDone()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      wide
      title={`Hoàn thành ${d.code} — cân bằng kho`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Quay lại đếm</Button>
          <Button variant="primary" disabled={!info || busy} onClick={() => void submit()}>
            Hoàn thành
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      {!info && <p className="k-muted">Đang kiểm tra…</p>}
      {info && (
        <>
          <p>
            Ghi sổ <b>số lệch = thực tế − tồn lúc đếm</b> vào tồn hiện tại. Hàng không có trong phiếu giữ
            nguyên tồn.
          </p>
          {info.lines.length > 0 && (
            <>
              <p>
                <Badge tone="warning">Có chứng từ xen ngang</Badge> {info.lines.length} dòng có bán / nhập sau
                lúc đếm. Mặc định giữ số lệch đã tính; nếu vừa đếm lại dòng đó thì tích "Đếm lại".
              </p>
              <table className="k-table" aria-label="Dòng có chứng từ xen ngang">
                <thead>
                  <tr>
                    <th>Hàng</th>
                    <th className="k-num">Tồn lúc đếm</th>
                    <th className="k-num">Tồn hiện tại</th>
                    <th className="k-num">Thực tế</th>
                    <th>Chứng từ xen ngang</th>
                    <th>Đếm lại</th>
                  </tr>
                </thead>
                <tbody>
                  {info.lines.map((l) => (
                    <tr key={l.lineId}>
                      <td>
                        <b>{l.productCode}</b> {l.productName}
                        <div className="k-muted">đếm lúc {formatDateTime(l.countedAt)}</div>
                      </td>
                      <td className="k-num">{formatQty(l.snapshotQty)}</td>
                      <td className="k-num">{formatQty(l.currentQty)}</td>
                      <td className="k-num">{formatQty(l.actualQty)}</td>
                      <td>
                        {l.docs.map((x) => (
                          <div key={`${x.docId}-${x.txnTime}`}>
                            {DOC_TYPES[x.docType] ? (
                              <Link to={DOC_TYPES[x.docType]!.open(x.docId, x.docCode)}>{x.docCode}</Link>
                            ) : (
                              x.docCode
                            )}{' '}
                            {formatQty(x.qtyChange)} · {formatDateTime(x.txnTime)}
                          </div>
                        ))}
                      </td>
                      <td>
                        <Checkbox
                          label="Đếm lại"
                          checked={recount.includes(l.lineId)}
                          onChange={(v) =>
                            setRecount((r) => (v ? [...r, l.lineId] : r.filter((x) => x !== l.lineId)))
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {info.blankCount > 0 && (
            <div style={{ margin: '12px 0' }}>
              <p>{info.blankCount} dòng chưa nhập số thực tế:</p>
              <Checkbox
                label="Bỏ khỏi phiếu (giữ nguyên tồn)"
                checked={blank === 'DROP'}
                onChange={() => setBlank('DROP')}
              />
              <br />
              <Checkbox
                label="Coi là 0 (trừ hết tồn)"
                checked={blank === 'ZERO'}
                onChange={() => setBlank('ZERO')}
              />
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            <Checkbox
              label="Kiểm toàn bộ kho — hàng chưa có trong phiếu coi là 0"
              checked={countAll}
              onChange={setCountAll}
            />
            {countAll && (
              <p style={{ color: 'var(--k-danger, #c62828)' }}>
                Cảnh báo: {info.countAllZeroCount} mặt hàng còn tồn trong kho nhưng không có trong phiếu sẽ về
                0.
              </p>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}

export function StocktakeEditorPage() {
  const { id = '' } = useParams()
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [d, setD] = useState<StocktakeDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [tab, setTab] = useState<Tab>('all')
  const [mode, setMode] = useState<'ADD' | 'OVERWRITE'>('ADD')
  const [scanQty, setScanQty] = useState('1')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [costEdits, setCostEdits] = useState<Record<string, string>>({})
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  const [cat, setCat] = useState('')
  const [completing, setCompleting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const cancelKey = useMemo(() => crypto.randomUUID(), [cancelling])
  const load = useCallback(async () => {
    try {
      setD(await api.get<StocktakeDetail>(ST(id)))
      setEdits({})
      setCostEdits({})
    } catch (e) {
      setErr(e)
    }
  }, [id])
  useEffect(() => {
    void load()
    void loadCategories()
      .then((c) => setCats(flattenCategories(c)))
      .catch(() => {})
  }, [load])
  const put = async (items: unknown[]) => {
    setErr(null)
    try {
      setD(await api.put<StocktakeDetail>(`${ST(id)}/lines`, items))
      return true
    } catch (e) {
      setErr(e)
      return false
    }
  }
  if (!d)
    return (
      <div className="k-page">
        <ErrorBanner error={err} />
      </div>
    )
  const draft = d.status === 'DRAFT'
  const canEdit = draft && s.can('inventory.stocktake.update')
  const showCost = s.can('cost.view')
  const rows = d.lines.filter((l) => tabOf(l).includes(tab))
  const count = (t: Tab) => d.lines.filter((l) => tabOf(l).includes(t)).length
  const sum = (f: (l: StocktakeLine) => string | null | undefined, pos?: boolean) =>
    d.lines
      .map((l) => toD(f(l) ?? '0'))
      .filter((x) => (pos === undefined ? true : pos ? x.gt(0) : x.lt(0)))
      .reduce((t, x) => t.plus(x), toD(0))
      .toString()
  const saveLine = async (l: StocktakeLine) => {
    const v = edits[l.id]
    if (v === undefined || v === (l.actualQty ?? '')) return
    await put([{ productId: l.productId, actualQty: v === '' ? null : v, mode: 'OVERWRITE' }])
  }
  const saveCost = async (l: StocktakeLine) => {
    const v = costEdits[l.id]
    if (v === undefined || v === (l.openingUnitCost ?? '')) return
    await put([{ productId: l.productId, openingUnitCost: v === '' ? null : v }])
  }
  return (
    <div className="k-page">
      <PageHeader
        title={
          <>
            Kiểm kho {d.code} {stocktakeStatus(d.status)} {d.isOpening && <Badge tone="info">Đầu kỳ</Badge>}
          </>
        }
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={() => nav('/stocktakes')}>Danh sách</Button>
            <PrintButton docType="KK" data={(shop) => stocktakePrintData(shop, d)} />
            {s.can('inventory.stocktake.create') && (
              <Button
                onClick={async () => {
                  try {
                    const r = await api.command<PostResultDto>(`${ST(id)}/copy`, {})
                    toast.success(`Đã sao chép thành ${r.code}`)
                    nav(`/stocktakes/${r.docId}`)
                  } catch (e) {
                    setErr(e)
                  }
                }}
              >
                Sao chép
              </Button>
            )}
            {d.status !== 'CANCELLED' && s.can('inventory.stocktake.cancel') && (
              <Button variant="danger" onClick={() => setCancelling(true)}>
                Hủy phiếu
              </Button>
            )}
            {draft && s.can('inventory.stocktake.complete') && (
              <Button variant="success" onClick={() => setCompleting(true)} disabled={!d.lines.length}>
                Hoàn thành
              </Button>
            )}
          </div>
        }
      />
      <ErrorBanner error={err} />
      <p>
        Kho <b>{d.warehouseName}</b> · Tạo {formatDateTime(d.txnTime)}
        {d.createdByName && <> bởi {d.createdByName}</>}
        {d.balancedAt && <> · Cân bằng {formatDateTime(d.balancedAt)}</>}
        {d.countAll && <> · Kiểm toàn bộ kho</>}
        {d.mergedFrom.length > 0 && <> · Gộp từ {d.mergedFrom.map((m) => m.code).join(', ')}</>}
      </p>
      {d.cancelReason && <p className="k-muted">Lý do hủy: {d.cancelReason}</p>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <span>Ghi chú:</span>
        <input
          className="k-input"
          style={{ width: 360 }}
          aria-label="Ghi chú phiếu"
          value={note ?? d.note ?? ''}
          disabled={d.status === 'CANCELLED' || !s.can('inventory.stocktake.update')}
          onChange={(e) => setNote(e.target.value)}
          onBlur={async () => {
            if (note === null || note === (d.note ?? '')) return
            try {
              setD(
                await api.request<StocktakeDetail>('PATCH', `${ST(id)}/info`, {
                  body: { note: note || null },
                }),
              )
              setNote(null)
            } catch (e) {
              setErr(e)
            }
          }}
        />
      </div>
      {canEdit && (
        <div
          style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}
          aria-label="Đếm hàng"
        >
          <div style={{ width: 340 }}>
            <SearchSuggest<ProductLookupDto>
              ariaLabel="Quét / tìm hàng để đếm"
              placeholder="Quét mã vạch / tìm mã, tên hàng"
              autoFocus
              load={(q) =>
                api
                  .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
                  .then((r) => r.items.filter((p) => p.type === 'GOODS'))
              }
              onPick={(p) => void put([{ productId: p.id, actualQty: scanQty || '1', mode }])}
              itemKey={(p) => p.id}
              renderItem={(p) => (
                <span>
                  <b>{p.code}</b> {p.fullName}
                </span>
              )}
            />
          </div>
          <span>SL đếm</span>
          <QtyInput
            aria-label="SL mỗi lần quét"
            value={scanQty}
            onChange={setScanQty}
            style={{ width: 70 }}
          />
          <select
            className="k-select"
            aria-label="Cách ghi số đếm"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'ADD' | 'OVERWRITE')}
          >
            <option value="ADD">Cộng thêm</option>
            <option value="OVERWRITE">Ghi đè</option>
          </select>
          <select
            className="k-select"
            aria-label="Nhóm hàng"
            value={cat}
            onChange={(e) => setCat(e.target.value)}
          >
            <option value="">Thêm cả nhóm hàng…</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <Button
            disabled={!cat}
            onClick={async () => {
              try {
                setD(await api.post<StocktakeDetail>(`${ST(id)}/add-category`, { categoryId: cat }))
                setCat('')
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Thêm nhóm
          </Button>
        </div>
      )}
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'all', label: `Tất cả (${count('all')})` },
          { key: 'match', label: `Khớp (${count('match')})` },
          { key: 'up', label: `Lệch tăng (${count('up')})` },
          { key: 'down', label: `Lệch giảm (${count('down')})` },
          { key: 'blank', label: `Chưa kiểm (${count('blank')})` },
          { key: 'inter', label: `Có chứng từ xen ngang (${count('inter')})` },
        ]}
      />
      <table className="k-table" aria-label="Dòng kiểm kho">
        <thead>
          <tr>
            <th>#</th>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            <th>ĐVT</th>
            <th className="k-num">Tồn lúc đếm</th>
            <th className="k-num">{draft ? 'Tồn hiện tại' : 'Tồn lúc cân bằng'}</th>
            <th className="k-num">Thực tế</th>
            <th className="k-num">SL lệch</th>
            {showCost && <th className="k-num">Giá trị lệch</th>}
            {showCost && d.isOpening && <th className="k-num">Giá vốn đầu kỳ</th>}
            {canEdit && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((l) => {
            const inter = tabOf(l).includes('inter')
            return (
              <tr key={l.id} style={inter ? { background: 'var(--k-warning-bg, #fff8e1)' } : undefined}>
                <td>{l.lineNo}</td>
                <td>{l.productCode}</td>
                <td>
                  {l.productName} {inter && <Badge tone="warning">Xen ngang</Badge>}
                  {l.countedAt && (
                    <div className="k-muted" style={{ fontSize: 12 }}>
                      đếm {formatDateTime(l.countedAt)}
                      {l.countedByName && ` · ${l.countedByName}`}
                    </div>
                  )}
                </td>
                <td>{l.unitName}</td>
                <td className="k-num">{l.actualQty === null ? '' : formatQty(l.snapshotQty)}</td>
                <td className="k-num">{formatQty(l.currentQty ?? '')}</td>
                <td className="k-num">
                  {canEdit ? (
                    <QtyInput
                      aria-label={`Thực tế ${l.productCode}`}
                      value={edits[l.id] ?? l.actualQty ?? ''}
                      onChange={(v) => setEdits((x) => ({ ...x, [l.id]: v }))}
                      onBlur={() => void saveLine(l)}
                      onKeyDown={(e) => e.key === 'Enter' && void saveLine(l)}
                      style={{ width: 90 }}
                    />
                  ) : (
                    formatQty(l.actualQty ?? '')
                  )}
                </td>
                <td className="k-num">{l.diffQty === null ? '' : formatQty(l.diffQty)}</td>
                {showCost && <td className="k-num">{formatMoney(l.diffValue ?? '')}</td>}
                {showCost && d.isOpening && (
                  <td className="k-num">
                    {canEdit ? (
                      <PriceInput
                        aria-label={`Giá vốn đầu kỳ ${l.productCode}`}
                        value={costEdits[l.id] ?? l.openingUnitCost ?? ''}
                        placeholder="giá vốn hiện tại"
                        onChange={(v) => setCostEdits((x) => ({ ...x, [l.id]: v }))}
                        onBlur={() => void saveCost(l)}
                        style={{ width: 110 }}
                      />
                    ) : (
                      formatMoney(l.openingUnitCost ?? '')
                    )}
                  </td>
                )}
                {canEdit && (
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Button size="sm" onClick={() => void put([{ productId: l.productId, mode: 'MATCH' }])}>
                      Khớp
                    </Button>{' '}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Bỏ dòng ${l.productCode}`}
                      onClick={async () => {
                        try {
                          setD(await api.del<StocktakeDetail>(`${ST(id)}/lines/${l.productId}`))
                        } catch (e) {
                          setErr(e)
                        }
                      }}
                    >
                      ✕
                    </Button>
                  </td>
                )}
              </tr>
            )
          })}
          {!rows.length && (
            <tr>
              <td colSpan={11} className="k-muted">
                {d.lines.length ? 'Không có dòng nào ở mục này' : 'Quét hoặc tìm hàng để bắt đầu đếm'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p style={{ textAlign: 'right' }} aria-label="Tóm tắt phiếu">
        Tổng thực tế <b>{formatQty(sum((l) => l.actualQty))}</b> · Lệch tăng{' '}
        <b>{formatQty(sum((l) => l.diffQty, true))}</b> · Lệch giảm{' '}
        <b>{formatQty(sum((l) => l.diffQty, false))}</b>
        {showCost && (
          <>
            {' '}
            · Giá trị lệch <b>{formatMoney(draft ? sum((l) => l.diffValue) : (d.totalDiffValue ?? ''))}</b>
          </>
        )}
      </p>
      <CompleteDialog
        d={d}
        open={completing}
        onClose={() => setCompleting(false)}
        onDone={() => {
          setCompleting(false)
          void load()
        }}
      />
      <ConfirmDialog
        open={cancelling}
        danger
        requireReason
        title={`Hủy ${d.code}`}
        message={
          draft
            ? 'Hủy phiếu tạm (chưa ghi sổ).'
            : 'Ghi đảo số lệch của từng dòng tại lúc hủy (thiếu −2 → +2, thừa +3 → −3). Thẻ kho ngày kiểm giữ nguyên.'
        }
        confirmText="Hủy phiếu"
        onClose={() => setCancelling(false)}
        onConfirm={async (reason) => {
          setCancelling(false)
          try {
            await api.command(`${ST(id)}/cancel`, { reason }, cancelKey)
            toast.success('Đã hủy phiếu')
            await load()
          } catch (e) {
            setErr(e)
          }
        }}
      />
    </div>
  )
}
