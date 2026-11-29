/**
 * Khung màn hình bán hàng (S06): đăng nhập (kèm mã máy), bố cục 04 C1 trống, Online/Offline,
 * tab hóa đơn dở lưu trên máy. Bán hàng thật làm ở S12; bán offline ở S19.
 */
import { useCallback, useEffect, useState } from 'react'
import type { LoginResult, MeDto, WarehouseDto } from '@kiot/api-client'
import {
  Button,
  Card,
  ErrorBanner,
  SearchSuggest,
  TextField,
  ToastProvider,
  formatMoney,
  useHotkeys,
} from '@kiot/ui'
import { api, saveDeviceCode, savedDeviceCode } from './api'
import { type DraftInvoice, db, loadDrafts, newDraft, pendingCount } from './db'
import { useOnline } from './online'
import './pos.css'

function Login({ onDone }: { onDone: (r: LoginResult) => void }) {
  const [u, setU] = useState('')
  const [p, setP] = useState('')
  const [device, setDevice] = useState(savedDeviceCode())
  const [err, setErr] = useState<unknown>(null)
  return (
    <div className="p-login">
      <Card>
        <h2 style={{ marginTop: 0 }}>Màn hình bán hàng</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setErr(null)
            try {
              const r = await api.login({ username: u, password: p, deviceCode: device || undefined })
              if (device) saveDeviceCode(device)
              if (r.device) api.setBranch(r.device.branchId)
              onDone(r)
            } catch (x) {
              setErr(x)
            }
          }}
        >
          <ErrorBanner error={err} />
          <TextField label="Tên đăng nhập" value={u} onChange={setU} autoFocus name="username" />
          <TextField label="Mật khẩu" type="password" value={p} onChange={setP} name="password" />
          <TextField
            label="Mã máy bán (vd. M001)"
            value={device}
            onChange={(v) => setDevice(v.toUpperCase())}
          />
          <Button
            variant="primary"
            type="submit"
            disabled={!u || !p}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            Vào bán hàng
          </Button>
        </form>
      </Card>
    </div>
  )
}

function Sell({ me, onLogout }: { me: MeDto; onLogout: () => void }) {
  const online = useOnline()
  const branchId = me.branchId!
  const [drafts, setDrafts] = useState<DraftInvoice[]>([])
  const [active, setActive] = useState<string>('')
  const [pending, setPending] = useState(0)
  const [warehouses, setWarehouses] = useState<WarehouseDto[]>([])
  const [wh, setWh] = useState('')
  useEffect(() => {
    void loadDrafts(me.user.id, branchId).then((d) => {
      setDrafts(d)
      setActive(d[0]!.id)
    })
    void pendingCount().then(setPending)
    void api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => {
        const sale = r.items.filter((w) => w.allowsDirectSale && w.status === 'ACTIVE')
        setWarehouses(sale)
        setWh(sale.find((w) => w.isDefault)?.id ?? sale[0]?.id ?? '')
      })
      .catch(() => {})
  }, [me.user.id, branchId])
  const addTab = useCallback(async () => {
    const n = drafts.length
      ? Math.max(...drafts.map((d) => Number.parseInt(d.title.replace(/\D/g, '') || '0', 10))) + 1
      : 1
    const d = newDraft(me.user.id, branchId, n)
    await db.drafts.put(d)
    setDrafts((x) => [...x, d])
    setActive(d.id)
  }, [drafts, me.user.id, branchId])
  const closeTab = async (id: string) => {
    await db.drafts.delete(id)
    const rest = drafts.filter((d) => d.id !== id)
    if (!rest.length) {
      const d = newDraft(me.user.id, branchId, 1)
      await db.drafts.put(d)
      rest.push(d)
    }
    setDrafts(rest)
    if (active === id) setActive(rest[0]!.id)
  }
  useHotkeys({
    F1: () => void addTab(),
    'Ctrl+Tab': () => {
      const i = drafts.findIndex((d) => d.id === active)
      if (drafts.length) setActive(drafts[(i + 1) % drafts.length]!.id)
    },
    F3: () => document.querySelector<HTMLInputElement>('#p-search input')?.focus(),
  })
  const branch = me.branches.find((b) => b.id === branchId)
  return (
    <div className="p-app">
      <header className="p-top">
        <div id="p-search">
          <SearchSuggest<{ id: string; name: string }>
            placeholder="Tìm hàng (F3) — mã, tên, mã vạch"
            load={async () => []}
            onPick={() => {}}
            renderItem={(x) => x.name}
            itemKey={(x) => x.id}
          />
        </div>
        <div className="p-tabs" role="tablist" aria-label="Hóa đơn đang mở">
          {drafts.map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={d.id === active}
              className={'p-tab' + (d.id === active ? ' p-tab--active' : '')}
              onClick={() => setActive(d.id)}
            >
              {d.title}
              <b
                role="button"
                aria-label={`Đóng ${d.title}`}
                onClick={(e) => {
                  e.stopPropagation()
                  void closeTab(d.id)
                }}
              >
                ✕
              </b>
            </button>
          ))}
          <button className="p-tab" onClick={() => void addTab()} aria-label="Thêm hóa đơn (F1)">
            +
          </button>
        </div>
        {warehouses.length > 1 ? (
          <select className="p-wh" aria-label="Kho bán" value={wh} onChange={(e) => setWh(e.target.value)}>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <span>{warehouses[0]?.name ?? ''}</span>
        )}
        <span className={'p-net ' + (online ? 'p-net--on' : 'p-net--off')} role="status">
          {online ? 'Online' : 'Offline'}
          {pending > 0 ? ` · ${pending} chờ đồng bộ` : ''}
        </span>
        <Button size="sm" onClick={onLogout}>
          Đăng xuất
        </Button>
      </header>
      <section className="p-body">
        <div className="p-cart">
          <table className="k-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Mã</th>
                <th>Tên hàng</th>
                <th>ĐVT</th>
                <th className="k-num">SL</th>
                <th className="k-num">Đơn giá</th>
                <th className="k-num">Thành tiền</th>
              </tr>
            </thead>
          </table>
          <div className="k-empty">Chưa có hàng — tìm hàng (F3) hoặc quét mã vạch.</div>
        </div>
        <aside className="p-pay">
          <div className="p-row">
            <span>{me.user.displayName}</span>
            <span className="k-muted">{branch?.name}</span>
          </div>
          <div className="p-row">
            <span>Khách hàng (F4)</span>
            <b>Khách lẻ</b>
          </div>
          <div className="p-row">
            <span>Tổng tiền hàng</span>
            <span>{formatMoney('0')}</span>
          </div>
          <div className="p-row">
            <span>Giảm giá</span>
            <span>{formatMoney('0')}</span>
          </div>
          <div className="p-row p-row--big">
            <span>Khách cần trả</span>
            <span>{formatMoney('0')}</span>
          </div>
          {!online && (
            <div className="k-alert k-alert--error">
              Mất kết nối — chưa bán được khi mất mạng ở phiên bản này.
            </div>
          )}
          <Button variant="primary" className="p-pay__btn" disabled>
            Thanh toán (F9)
          </Button>
        </aside>
      </section>
      <footer className="p-foot">
        <span>
          <span className="k-kbd">F1</span> Hóa đơn mới
        </span>
        <span>
          <span className="k-kbd">F3</span> Tìm hàng
        </span>
        <span>
          <span className="k-kbd">F4</span> Khách hàng
        </span>
        <span>
          <span className="k-kbd">F9</span> Thanh toán
        </span>
        <span>
          <span className="k-kbd">Ctrl+Tab</span> Đổi hóa đơn
        </span>
      </footer>
    </div>
  )
}

export function App() {
  const [me, setMe] = useState<MeDto | null>(null)
  const [loading, setLoading] = useState(api.isLoggedIn)
  const [err, setErr] = useState<unknown>(null)
  const load = useCallback(async () => {
    if (!api.isLoggedIn) return setLoading(false)
    try {
      const m = await api.me()
      if (!api.branchId && m.branches[0]) {
        api.setBranch(m.branches[0].id)
        setMe(await api.me())
      } else setMe(m)
    } catch (e) {
      setErr(e)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  return (
    <ToastProvider>
      {loading ? (
        <div className="k-empty">Đang tải…</div>
      ) : me ? (
        <Sell
          me={me}
          onLogout={async () => {
            await api.logout()
            setMe(null)
          }}
        />
      ) : (
        <>
          <ErrorBanner error={err} />
          <Login onDone={() => void load()} />
        </>
      )}
    </ToastProvider>
  )
}
