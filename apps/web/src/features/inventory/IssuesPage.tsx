/**
 * Xuất hủy (XH, 03 B4b) và Xuất dùng nội bộ (XD, 03 B4c) — S14. Dùng chung 1 màn hình theo `kind`:
 * danh sách (?open=<id> mở chi tiết), chi tiết (hủy — ghi đảo tại lúc hủy, sao chép, sửa thông tin chung),
 * lập / sửa phiếu tạm → hoàn thành (giá trị = giá vốn hiện tại). Ô "Chứng từ liên quan" (vd. mã phiếu chuyển bị lệch).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type { Page, PostResultDto, ProductLookupDto, WarehouseDto } from '@kiot/api-client'
import { businessDate, money, toD } from '@kiot/domain-core'
import {
  MultiSelect,
  Button,
  ConfirmDialog,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  PageHeader,
  QtyInput,
  SearchSuggest,
  SelectField,
  StatusBadge,
  TextField,
  formatDateTime,
  formatMoney,
  formatQty,
  issuePrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { SerialBox } from '../../lib/SerialBox'
import { dt, InfoGrid } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { useBranchSetting } from '../../lib/use-branch-setting'
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import type { BranchUser, IssueDetail, IssueKind, IssueListItem, NamedItem } from './types'
import { ChangeTimeButton } from '../platform/ChangeTimeButton'

const CFG = {
  XH: {
    title: 'Xuất hủy',
    path: '/disposals',
    api: '/api/v1/inventory/disposals',
    cats: '/api/v1/inventory/disposal-reasons',
    catLabel: 'Lý do hủy',
    handler: 'Người xuất hủy',
    perm: {
      create: 'inventory.disposal.create',
      update: 'inventory.disposal.update',
      cancel: 'inventory.disposal.cancel',
      approve: 'inventory.disposal.approve',
    },
    cancelMsg:
      'Ghi đảo tại lúc hủy: hàng nhập lại kho đúng giá trị đã xuất. Chi phí xuất hủy ngày gốc giữ nguyên, ngày hủy ghi số âm.',
  },
  XD: {
    title: 'Xuất dùng nội bộ',
    path: '/internal-issues',
    api: '/api/v1/inventory/internal-issues',
    cats: '/api/v1/inventory/internal-issue-types',
    catLabel: 'Loại xuất',
    handler: 'Người xuất',
    perm: {
      create: 'inventory.internal_issue.create',
      update: 'inventory.internal_issue.update',
      cancel: 'inventory.internal_issue.cancel',
      approve: 'inventory.internal_issue.approve',
    },
    cancelMsg: 'Ghi đảo tại lúc hủy: hàng nhập lại kho đúng giá trị đã xuất.',
  },
} as const

function Detail({
  kind,
  id,
  onClose,
  onChanged,
}: {
  kind: IssueKind
  id: string | null
  onClose: () => void
  onChanged: () => void
}) {
  const c = CFG[kind]
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [d, setD] = useState<IssueDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const key = useMemo(() => crypto.randomUUID(), [cancel, id])
  const load = async () => id && setD(await api.get<IssueDetail>(`${c.api}/${id}`))
  useEffect(() => {
    setD(null)
    setNote(null)
    void load().catch(setErr)
  }, [id])
  if (!id) return null
  const showCost = s.can('cost.view')
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null)
    try {
      await fn()
      toast.success(ok)
      onChanged()
      await load()
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <Modal open wide title={d ? `${c.title} ${d.code}` : c.title} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <InfoGrid
            items={[
              { label: 'Thời gian', value: formatDateTime(d.txnTime) },
              { label: 'Trạng thái', value: <StatusBadge status={d.status} /> },
              { label: c.catLabel, value: <b>{d.categoryName}</b> },
              { label: 'Kho', value: d.warehouseName },
              { label: c.handler, value: d.handledByName },
              kind === 'XD' && { label: 'Người nhận', value: d.receiverName ?? '—' },
              { label: 'Người tạo', value: d.createdByName },
              { label: 'Số mặt hàng', value: `${d.lines.length} mặt hàng` },
              { label: 'Chứng từ liên quan', value: d.relatedDoc && <b>{d.relatedDoc.code}</b> },
              { label: 'Cập nhật lúc', value: dt(d.updatedAt) },
              !!d.cancelReason && {
                label: 'Lý do hủy',
                value: `${d.cancelReason}${d.cancelledAt ? ` — ${formatDateTime(d.cancelledAt)}` : ''}`,
                wide: true,
              },
            ]}
          />
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th className="k-num">SL</th>
                {showCost && <th className="k-num">Giá vốn</th>}
                {showCost && <th className="k-num">Giá trị</th>}
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.productCode}</td>
                  <td>
                    {l.productName} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                    {l.serials?.length ? (
                      <div className="k-muted" data-serials style={{ fontSize: 12 }}>
                        Serial/IMEI: {l.serials.join(', ')}
                      </div>
                    ) : null}
                  </td>
                  <td className="k-num">{formatQty(l.qty)}</td>
                  {showCost && <td className="k-num">{formatMoney(l.unitCost ?? '')}</td>}
                  {showCost && <td className="k-num">{formatMoney(l.value ?? '')}</td>}
                  <td>{l.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {showCost && d.status !== 'DRAFT' && (
            <p style={{ textAlign: 'right' }}>
              Tổng giá trị <b>{formatMoney(d.totalValue ?? '')}</b>
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}>
            <span>Ghi chú:</span>
            <input
              className="k-input"
              style={{ flex: 1 }}
              aria-label="Ghi chú phiếu"
              value={note ?? d.note ?? ''}
              disabled={d.status === 'CANCELLED' || !s.can(c.perm.update)}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => {
                if (note === null || note === (d.note ?? '')) return
                void act(
                  () => api.request('PATCH', `${c.api}/${d.id}/info`, { body: { note: note || null } }),
                  'Đã lưu ghi chú',
                )
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <PrintButton
              docType={kind}
              data={(shop) => issuePrintData(shop, showCost ? d : { ...d, totalValue: undefined })}
            />
            {s.can(c.perm.create) && (
              <Button
                onClick={() =>
                  void act(async () => {
                    const r = await api.command<PostResultDto>(`${c.api}/${d.id}/copy`, {})
                    nav(`${c.path}/${r.docId}/edit`)
                  }, 'Đã sao chép')
                }
              >
                Sao chép
              </Button>
            )}
            {d.status === 'DRAFT' && s.can(c.perm.create) && (
              <Button onClick={() => nav(`${c.path}/${d.id}/edit`)}>Sửa phiếu tạm</Button>
            )}
            {d.status === 'COMPLETED' && (
              <ChangeTimeButton
                docType={kind}
                docId={d.id}
                code={d.code}
                txnTime={d.txnTime}
                onChanged={() => {
                  onChanged()
                  void load().catch(setErr)
                }}
              />
            )}
            {d.status !== 'CANCELLED' && s.can(c.perm.cancel) && (
              <Button variant="danger" onClick={() => setCancel(true)}>
                Hủy phiếu
              </Button>
            )}
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${d.code}`}
            message={d.status === 'DRAFT' ? 'Hủy phiếu tạm (chưa ghi sổ).' : c.cancelMsg}
            confirmText="Hủy phiếu"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              await act(() => api.command(`${c.api}/${d.id}/cancel`, { reason }, key), 'Đã hủy phiếu')
            }}
          />
        </>
      )}
    </Modal>
  )
}

export function IssueListPage({ kind }: { kind: IssueKind }) {
  const c = CFG[kind]
  const s = useSession()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  // Lọc nhiều điều kiện như KiotViet: trạng thái, lý do / loại xuất, người tạo, người xuất (nội bộ: người nhận) — chọn nhiều.
  const [status, setStatus] = useState<string[]>([])
  const [catIds, setCatIds] = useState<string[]>([])
  const [receivers, setReceivers] = useState<string[]>([])
  const [cats, setCats] = useState<NamedItem[]>([])
  useEffect(() => {
    void api
      .get<{ items: NamedItem[] }>(c.cats)
      .then((r) => setCats(r.items))
      .catch(() => setCats([]))
  }, [kind])
  const [q, setQ] = useState(params.get('q') ?? '')
  const open = params.get('open')
  // H11 (KV-059): lọc người tạo, người xuất.
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const [handledBy, setHandledBy] = useState<string[]>([])
  const users = useBranchUsers()
  const page = usePage<IssueListItem>(
    (cursor) =>
      api.get<Page<IssueListItem>>(c.api, {
        from: open || params.get('q') ? undefined : range.from,
        to: open || params.get('q') ? undefined : range.to,
        status: status.join(',') || undefined,
        q,
        ...(catIds.length ? { categoryId: catIds.join(',') } : {}),
        ...(kind === 'XD' && receivers.length ? { receiverUserId: receivers.join(',') } : {}),
        ...(createdBy.length ? { createdBy: createdBy.join(',') } : {}),
        ...(handledBy.length ? { handledBy: handledBy.join(',') } : {}),
        cursor,
      }),
    [
      range.from,
      range.to,
      status.join(','),
      catIds.join(','),
      receivers.join(','),
      q,
      createdBy.join(','),
      handledBy.join(','),
      s.branchId,
      kind,
    ],
  )
  const showCost = s.can('cost.view')
  return (
    <div className="k-page">
      <PageHeader
        title={c.title}
        actions={
          s.can(c.perm.create) && (
            <Button variant="primary" onClick={() => nav(`${c.path}/new`)}>
              + {c.title}
            </Button>
          )
        }
      />
      <div style={{ marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id={`issues-${kind}`}
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setParams({ open: x.id })}
        exportName={kind === 'XH' ? 'xuat-huy' : 'xuat-dung-noi-bo'}
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 240 }}
              placeholder="Tìm mã phiếu, mã / tên hàng"
              aria-label={`Tìm phiếu ${c.title.toLowerCase()}`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'DRAFT', label: 'Phiếu tạm' },
                { value: 'COMPLETED', label: 'Hoàn thành' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <UserMultiSelect label="Người tạo" users={users} value={createdBy} onChange={setCreatedBy} />
            <UserMultiSelect label={c.handler} users={users} value={handledBy} onChange={setHandledBy} />
            {cats.length > 0 && (
              <MultiSelect
                label={c.catLabel}
                options={cats.map((x) => ({ value: x.id, label: x.name }))}
                value={catIds}
                onChange={setCatIds}
              />
            )}
            {kind === 'XD' && (
              <UserMultiSelect label="Người nhận" users={users} value={receivers} onChange={setReceivers} />
            )}
          </>
        }
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 130 },
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (x) => formatDateTime(x.txnTime),
            exportValue: (x) => x.txnTime,
          },
          { key: 'categoryName', title: c.catLabel, width: 160 },
          { key: 'warehouseName', title: 'Kho', width: 130 },
          {
            key: 'totalQty',
            title: 'Tổng SL',
            align: 'right',
            width: 90,
            render: (x) => formatQty(x.totalQty),
          },
          ...(showCost
            ? [
                {
                  key: 'totalValue',
                  title: 'Tổng giá trị',
                  align: 'right' as const,
                  width: 120,
                  render: (x: IssueListItem) => formatMoney(x.totalValue ?? ''),
                },
              ]
            : []),
          {
            key: 'relatedDoc',
            title: 'Chứng từ liên quan',
            width: 140,
            render: (x) => x.relatedDoc?.code ?? '',
            exportValue: (x) => x.relatedDoc?.code ?? '',
          },
          { key: 'handledByName', title: c.handler, width: 130, render: (x) => x.handledByName ?? '' },
          {
            key: 'createdByName',
            title: 'Người tạo',
            width: 130,
            hidden: true,
            render: (x) => x.createdByName ?? '',
          },
          { key: 'note', title: 'Ghi chú', render: (x) => x.note ?? '' },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 110,
            render: (x) => <StatusBadge status={x.status} />,
            exportValue: (x) => x.status,
          },
        ]}
      />
      <Detail kind={kind} id={open} onClose={() => setParams({})} onChanged={() => void page.reload()} />
    </div>
  )
}

interface ELine {
  key: string
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  note: string
  /** CR-035: Serial/IMEI. */
  serialTracked?: boolean
  conv?: string
  serials?: string[]
}

export function IssueEditorPage({ kind }: { kind: IssueKind }) {
  const c = CFG[kind]
  const { id } = useParams()
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const serialOn = useBranchSetting<boolean>('serial_tracking_enabled') === true
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [cats, setCats] = useState<NamedItem[]>([])
  const [users, setUsers] = useState<BranchUser[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [handledBy, setHandledBy] = useState('')
  const [receiver, setReceiver] = useState('')
  const [related, setRelated] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<ELine[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [])
  // H11 (KV-059): tồn + giá vốn từng dòng lúc lập phiếu (giá vốn theo quyền), giá trị = giá vốn × SL (chỉ hiển thị).
  const showCost = s.can('cost.view')
  const [hints, setHints] = useState<Record<string, { onHand?: string; unitCost?: string }>>({})
  const idsKey = [...new Set(lines.map((l) => l.productId))].sort().join(',')
  useEffect(() => {
    const need = idsKey.split(',').filter((x) => x && !hints[x])
    if (!need.length) return
    void api
      .get<{ items: { productId: string; onHand?: string; unitCost?: string }[] }>(
        '/api/v1/inventory/stock-hints',
        { ids: need.join(',') },
      )
      .then((r) => setHints((h) => ({ ...h, ...Object.fromEntries(r.items.map((x) => [x.productId, x])) })))
      .catch(() => {})
  }, [idsKey, s.branchId])
  const lineValue = (l: ELine) => {
    const c = hints[l.productId]?.unitCost
    return c === undefined ? null : money(toD(c).times(l.qty || '0')).toString()
  }
  const totalValue = lines.reduce((a, l) => a.plus(lineValue(l) ?? '0'), toD(0)).toString()
  useEffect(() => {
    void api.get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses').then((r) => {
      const ws = r.items.filter((w) => w.branchId === s.branchId && w.status === 'ACTIVE')
      setWarehouses(ws)
      setWarehouseId((x) => x || (ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? ''))
    })
    void api.get<{ items: NamedItem[] }>(c.cats).then((r) => setCats(r.items))
    void api
      .get<{ items: BranchUser[] }>('/api/v1/inventory/branch-users')
      .then((r) => setUsers(r.items))
      .catch(() => {})
  }, [s.branchId, kind])
  useEffect(() => {
    if (!id) return
    void api
      .get<IssueDetail>(`${c.api}/${id}`)
      .then((d) => {
        verRef.current = d.updatedAt
        setWarehouseId(d.warehouseId)
        setCategoryId(d.categoryId)
        setHandledBy(d.handledBy ?? '')
        setReceiver(d.receiverUserId ?? '')
        setRelated(d.relatedDoc?.code ?? '')
        setNote(d.note ?? '')
        setLines(
          d.lines.map((l) => ({
            key: l.id,
            productId: l.productId,
            code: l.productCode,
            name: l.productName,
            unitName: l.unitName,
            qty: l.qty,
            note: l.note ?? '',
            serialTracked: l.isSerialTracked,
            serials: l.serials ?? undefined,
          })),
        )
      })
      .catch(setErr)
  }, [id, kind])
  /** S21: updatedAt lúc mở phiếu tạm — máy chủ báo khi người khác vừa lưu phiếu (VERSION_CONFLICT). */
  const verRef = useRef<string | null>(null)
  const body = () => ({
    warehouseId,
    categoryId,
    handledBy: handledBy || null,
    ...(kind === 'XD' ? { receiverUserId: receiver || null } : {}),
    relatedDocCode: related.trim() || null,
    note: note || null,
    lines: lines
      .filter((l) => toD(l.qty || '0').gt(0))
      .map((l) => ({
        productId: l.productId,
        qty: l.qty,
        note: l.note || null,
        ...(l.serials?.length ? { serials: l.serials } : {}),
      })),
  })
  const save = async (complete: boolean) => {
    setBusy(true)
    setErr(null)
    try {
      let r: PostResultDto
      if (id) {
        const u = await api.put<PostResultDto>(`${c.api}/${id}`, body(), {
          headers: verRef.current ? { 'If-Match': verRef.current } : {},
        })
        verRef.current = u.updatedAt ?? verRef.current
        r = complete
          ? await api.command<PostResultDto>(`${c.api}/${id}/complete`, {}, key)
          : await api.get<PostResultDto>(`${c.api}/${id}`)
      } else
        r = await api.command<PostResultDto>(
          c.api,
          { action: complete ? 'complete' : 'draft', ...body() },
          key,
        )
      toast.success(complete ? `Đã hoàn thành ${r.code}` : `Đã lưu tạm ${r.code}`)
      nav(`${c.path}?open=${r.docId ?? id}`)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const ok = warehouseId && categoryId && lines.some((l) => toD(l.qty || '0').gt(0))
  return (
    <div className="k-page">
      <PageHeader
        title={id ? `Sửa phiếu tạm — ${c.title}` : c.title}
        actions={<Button onClick={() => nav(c.path)}>Quay lại</Button>}
      />
      <ErrorBanner error={err} />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <div style={{ width: 200 }}>
          <SelectField
            label="Kho"
            value={warehouseId}
            onChange={setWarehouseId}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
        </div>
        <div style={{ width: 220 }}>
          <SelectField
            label={c.catLabel}
            value={categoryId}
            onChange={setCategoryId}
            placeholder={`Chọn ${c.catLabel.toLowerCase()}`}
            options={cats.map((x) => ({ value: x.id, label: x.name }))}
          />
        </div>
        <div style={{ width: 200 }}>
          <SelectField
            label={c.handler}
            value={handledBy}
            onChange={setHandledBy}
            placeholder="Người đăng nhập"
            options={users.map((u) => ({ value: u.id, label: u.displayName }))}
          />
        </div>
        {kind === 'XD' && (
          <div style={{ width: 200 }}>
            <SelectField
              label="Người nhận"
              value={receiver}
              onChange={setReceiver}
              placeholder="—"
              options={users.map((u) => ({ value: u.id, label: u.displayName }))}
            />
          </div>
        )}
        <div style={{ width: 180 }}>
          <TextField
            label="Chứng từ liên quan"
            placeholder="vd. CH000012"
            value={related}
            onChange={setRelated}
          />
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <TextField label="Ghi chú" value={note} onChange={setNote} />
        </div>
      </div>
      <div style={{ width: 360, marginBottom: 12 }}>
        <SearchSuggest<ProductLookupDto>
          ariaLabel="Tìm hàng xuất"
          placeholder="Quét mã vạch / tìm mã, tên hàng"
          autoFocus
          load={(q) =>
            api
              .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
              .then((r) => r.items.filter((p) => p.type === 'GOODS'))
          }
          onPick={(p) =>
            setLines((x) => {
              const i = x.findIndex((l) => l.productId === p.id)
              if (i >= 0)
                return x.map((l, j) =>
                  j === i
                    ? {
                        ...l,
                        qty: toD(l.qty || '0')
                          .plus(1)
                          .toString(),
                      }
                    : l,
                )
              return [
                ...x,
                {
                  key: crypto.randomUUID(),
                  productId: p.id,
                  code: p.code,
                  name: p.fullName,
                  unitName: p.unitName,
                  qty: '1',
                  note: '',
                  serialTracked: p.isSerialTracked,
                  conv: p.conversionValue,
                },
              ]
            })
          }
          itemKey={(p) => p.id}
          renderItem={(p) => (
            <span>
              <b>{p.code}</b> {p.fullName}
            </span>
          )}
        />
      </div>
      <table className="k-table" aria-label="Dòng hàng xuất">
        <thead>
          <tr>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            <th>ĐVT</th>
            <th className="k-num">Tồn</th>
            <th className="k-num">SL</th>
            {showCost && <th className="k-num">Giá vốn</th>}
            {showCost && <th className="k-num">Giá trị</th>}
            <th>Ghi chú</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.key}>
              <td>{l.code}</td>
              <td>
                {l.name}
                {serialOn && l.serialTracked && (
                  <SerialBox
                    label={`Serial/IMEI ${l.code}`}
                    serials={l.serials ?? []}
                    onChange={(next) =>
                      setLines((x) =>
                        x.map((y, j) =>
                          j === i
                            ? {
                                ...y,
                                serials: next,
                                ...(next.length && toD(y.conv || '0').eq(1)
                                  ? { qty: String(next.length) }
                                  : {}),
                              }
                            : y,
                        ),
                      )
                    }
                  />
                )}
              </td>
              <td>{l.unitName}</td>
              <td className="k-num">
                {hints[l.productId]?.onHand !== undefined ? formatQty(hints[l.productId]!.onHand) : ''}
              </td>
              <td className="k-num">
                <QtyInput
                  aria-label={`SL ${l.code}`}
                  value={l.qty}
                  onChange={(v) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: v } : y)))}
                  style={{ width: 90 }}
                />
              </td>
              {showCost && <td className="k-num">{formatMoney(hints[l.productId]?.unitCost ?? '')}</td>}
              {showCost && (
                <td className="k-num" data-testid={`gia-tri-${l.code}`}>
                  {formatMoney(lineValue(l) ?? '')}
                </td>
              )}
              <td>
                <input
                  className="k-input"
                  aria-label={`Ghi chú ${l.code}`}
                  value={l.note}
                  onChange={(e) =>
                    setLines((x) => x.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))
                  }
                />
              </td>
              <td>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setLines((x) => x.filter((_, j) => j !== i))}
                >
                  ✕
                </Button>
              </td>
            </tr>
          ))}
          {!lines.length && (
            <tr>
              <td colSpan={showCost ? 9 : 7} className="k-muted">
                Quét hoặc tìm hàng để thêm dòng
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="k-muted">
        {showCost && lines.length > 0 && (
          <>
            Tổng giá trị ước tính: <b data-testid="issue-total-value">{formatMoney(totalValue)}</b> ·{' '}
          </>
        )}
        Giá trị xuất = giá vốn hiện tại lúc hoàn thành (không nhập tay).
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button disabled={!ok || busy} onClick={() => void save(false)}>
          Lưu tạm
        </Button>
        {s.can(c.perm.approve) ? (
          <Button variant="success" disabled={!ok || busy} onClick={() => void save(true)}>
            Hoàn thành
          </Button>
        ) : (
          <span className="k-muted" style={{ alignSelf: 'center' }}>
            Lưu tạm rồi báo người có quyền duyệt hoàn thành phiếu
          </span>
        )}
      </div>
    </div>
  )
}
