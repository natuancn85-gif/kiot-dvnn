/**
 * Kiểm kho (S14, 03 B4a): danh sách phiếu, tạo phiếu tạm (thường / đầu kỳ), gộp nhiều phiếu tạm cùng kho.
 * Đếm, hoàn thành, hủy: màn hình phiếu /stocktakes/:id (StocktakeEditorPage).
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Page, PostResultDto, WarehouseDto } from '@kiot/api-client'
import { businessDate, toD } from '@kiot/domain-core'
import {
  MultiSelect,
  Badge,
  Button,
  Checkbox,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  PageHeader,
  SelectField,
  StatusBadge,
  TextField,
  formatDateTime,
  formatMoney,
  formatQty,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import type { StocktakeListItem } from './types'

const STATUS_TEXT: Record<string, string> = {
  DRAFT: 'Phiếu tạm',
  COMPLETED: 'Đã cân bằng kho',
  CANCELLED: 'Đã hủy',
}
export const stocktakeStatus = (s: string) =>
  s === 'COMPLETED' ? <Badge tone="success">Đã cân bằng kho</Badge> : <StatusBadge status={s} />

function NewDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSession()
  const nav = useNavigate()
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [opening, setOpening] = useState(false)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open])
  useEffect(() => {
    if (!open) return
    void api.get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses').then((r) => {
      const ws = r.items.filter((w) => w.branchId === s.branchId && w.status === 'ACTIVE')
      setWarehouses(ws)
      setWarehouseId(ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? '')
    })
  }, [open, s.branchId])
  if (!open) return null
  return (
    <Modal
      open
      title="Tạo phiếu kiểm kho"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!warehouseId || busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await api.command<PostResultDto>(
                  '/api/v1/inventory/stocktakes',
                  { action: 'draft', warehouseId, isOpening: opening, note: note || null, lines: [] },
                  key,
                )
                nav(`/stocktakes/${r.docId}`)
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Tạo phiếu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <SelectField
        label="Kho kiểm"
        value={warehouseId}
        onChange={setWarehouseId}
        options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
      />
      <TextField label="Ghi chú (vd. khu A, kệ 1–3)" value={note} onChange={setNote} />
      {s.can('cost.view') && (
        <Checkbox
          label="Kiểm kho đầu kỳ (nhập tồn đầu khi mới dùng phần mềm — có ô giá vốn)"
          checked={opening}
          onChange={setOpening}
        />
      )}
    </Modal>
  )
}

export function StocktakesPage() {
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  // Lọc nhiều điều kiện: trạng thái đánh dấu nhiều (như KiotViet); trống = mọi trạng thái.
  const [status, setStatus] = useState<string[]>([])
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  // H11 (KV-058): lọc người tạo.
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const users = useBranchUsers()
  const [selected, setSelected] = useState<string[]>([])
  const [creating, setCreating] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const page = usePage<StocktakeListItem>(
    (cursor) =>
      api.get<Page<StocktakeListItem>>('/api/v1/inventory/stocktakes', {
        from: range.from,
        to: range.to,
        status: status.join(',') || undefined,
        q,
        ...(createdBy.length ? { createdBy: createdBy.join(',') } : {}),
        cursor,
      }),
    [range.from, range.to, status.join(','), q, createdBy.join(','), s.branchId],
  )
  const drafts = page.rows.filter((r) => selected.includes(r.id) && r.status === 'DRAFT')
  const merge = async () => {
    setErr(null)
    try {
      const r = await api.command<PostResultDto>('/api/v1/inventory/stocktakes/merge', {
        ids: drafts.map((d) => d.id),
      })
      toast.success(`Đã gộp thành phiếu ${r.code}`)
      nav(`/stocktakes/${r.docId}`)
    } catch (e) {
      setErr(e)
    }
  }
  const showCost = s.can('cost.view')
  return (
    <div className="k-page">
      <PageHeader
        title="Kiểm kho"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            {s.can('inventory.stocktake.merge') && (
              <Button disabled={drafts.length < 2} onClick={() => void merge()}>
                Gộp phiếu ({drafts.length})
              </Button>
            )}
            {s.can('inventory.stocktake.create') && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                + Kiểm kho
              </Button>
            )}
          </div>
        }
      />
      <div style={{ marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={err ?? page.error} />
      <DataTable
        id="stocktakes"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => nav(`/stocktakes/${x.id}`)}
        selectable
        selected={selected}
        onSelect={setSelected}
        exportName="kiem-kho"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 240 }}
              placeholder="Tìm mã phiếu, mã / tên hàng"
              aria-label="Tìm phiếu kiểm kho"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'DRAFT', label: 'Phiếu tạm' },
                { value: 'COMPLETED', label: 'Đã cân bằng kho' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <UserMultiSelect label="Người tạo" users={users} value={createdBy} onChange={setCreatedBy} />
          </>
        }
        columns={[
          {
            key: 'code',
            title: 'Mã phiếu',
            width: 140,
            render: (x) => (
              <>
                {x.code} {x.isOpening && <Badge tone="info">Đầu kỳ</Badge>}
              </>
            ),
            exportValue: (x) => x.code,
          },
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (x) => formatDateTime(x.balancedAt ?? x.txnTime),
            exportValue: (x) => x.balancedAt ?? x.txnTime,
          },
          { key: 'warehouseName', title: 'Kho', width: 140 },
          { key: 'lineCount', title: 'Số dòng', align: 'right', width: 80 },
          {
            key: 'totalActual',
            title: 'Tổng thực tế',
            align: 'right',
            width: 110,
            render: (x) => formatQty(x.totalActual),
          },
          {
            key: 'totalIncrease',
            title: 'Lệch tăng',
            align: 'right',
            width: 100,
            render: (x) => formatQty(x.totalIncrease),
          },
          {
            key: 'totalDecrease',
            title: 'Lệch giảm',
            align: 'right',
            width: 100,
            render: (x) => formatQty(x.totalDecrease),
          },
          {
            key: 'totalDiff',
            title: 'Tổng chênh lệch',
            align: 'right',
            width: 120,
            render: (x) => formatQty(toD(x.totalIncrease).minus(x.totalDecrease).toString()),
            exportValue: (x) => toD(x.totalIncrease).minus(x.totalDecrease).toString(),
          },
          ...(showCost
            ? [
                {
                  key: 'totalDiffValue',
                  title: 'Giá trị lệch',
                  align: 'right' as const,
                  width: 120,
                  render: (x: StocktakeListItem) => formatMoney(x.totalDiffValue ?? ''),
                },
              ]
            : []),
          {
            key: 'balancedAt',
            title: 'Ngày cân bằng',
            width: 150,
            render: (x) => (x.balancedAt ? formatDateTime(x.balancedAt) : ''),
            exportValue: (x) => x.balancedAt ?? '',
          },
          { key: 'createdByName', title: 'Người tạo', width: 130, render: (x) => x.createdByName ?? '' },
          {
            key: 'countedByName',
            title: 'Người kiểm',
            width: 130,
            hidden: true,
            render: (x) => x.countedByName ?? '',
          },
          { key: 'note', title: 'Ghi chú', render: (x) => x.note ?? '' },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 140,
            render: (x) => stocktakeStatus(x.status),
            exportValue: (x) => STATUS_TEXT[x.status] ?? x.status,
          },
        ]}
      />
      <p className="k-muted">
        Hàng không có trong phiếu giữ nguyên tồn. Nhiều người kiểm nhiều khu: mỗi người 1 phiếu tạm rồi chọn
        các phiếu → Gộp phiếu.
      </p>
      <NewDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
