import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  BarChart3,
  Bell as BellIcon,
  BookOpen,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  ClipboardList,
  Landmark,
  LayoutDashboard,
  LogOut,
  Package,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  UserRound,
  Users,
  Wallet,
  IdCard,
} from 'lucide-react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import type { NotificationDto, Page } from '@kiot/api-client'
import { Spinner, formatDateTime } from '@kiot/ui'
import { showNotification, useOpenNotification } from '../features/platform/NotificationsPage'
import { OWNER_ALERT_TEMPLATES, ownerAlertText } from '../features/platform/notification-text'
import { api } from '../lib/api'
import { type MenuGroup, type MenuItem, SETTINGS_MENU, visibleMenu } from '../lib/menu'
import { useSession } from '../lib/session'
import { guessPosUrl, openPos, usePosUrl } from '../lib/pos-link'
import './shell.css'

export { guessPosUrl }

/**
 * CR-054 (chủ dự án 05/12/2026): dải cảnh báo hủy / sửa chứng từ — hiện ở đầu MỌI trang của Chủ cửa hàng (nhân viên hủy) và của
 * chính người hủy, cho đến khi bấm "Đã xem" (nút "Đánh dấu đã đọc tất cả" của chuông không xóa được). 1 phút cập nhật 1 lần.
 */
function CancelAlerts() {
  const s = useSession()
  const loc = useLocation()
  const { open } = useOpenNotification()
  const [items, setItems] = useState<NotificationDto[]>([])
  const load = useCallback(async () => {
    try {
      const r = await api.get<Page<NotificationDto>>(
        '/api/v1/platform/notifications',
        { unread: true, template: OWNER_ALERT_TEMPLATES, limit: 50 },
        { branch: false },
      )
      setItems(r.items)
    } catch {
      /* mất mạng: giữ danh sách cũ */
    }
  }, [])
  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 60_000)
    const changed = () => void load()
    window.addEventListener('k-alerts-changed', changed)
    return () => {
      clearInterval(t)
      window.removeEventListener('k-alerts-changed', changed)
    }
  }, [load, loc.pathname])
  if (!items.length) return null
  const owner = !!s.me?.user.isOwner
  // Chỉ Chủ cửa hàng bấm "Đã xem" được (máy chủ cũng chặn) — khi đó cảnh báo hết cho cả người làm.
  const seen = async (ids: string[]) => {
    for (const id of ids)
      await api
        .post(`/api/v1/platform/notifications/${id}/read`, undefined, { branch: false })
        .catch(() => {})
    await load()
  }
  return (
    <div className="w-cancel-alert" role="region" aria-label="Cảnh báo cần chủ xem">
      <div className="w-cancel-alert__head">
        <strong>
          <span aria-hidden="true">⚠ </span>
          {owner
            ? `CẢNH BÁO: ${items.length} việc nhân viên đã làm cần Chủ cửa hàng xem`
            : `CẢNH BÁO: ${items.length} việc của bạn đã báo Chủ cửa hàng — chỉ hết khi chủ xem`}
        </strong>
        <span>
          <Link to="/alerts" className="w-cancel-alert__btn">
            Mở trang Cảnh báo
          </Link>
          {owner && (
            <button
              type="button"
              className="w-cancel-alert__btn"
              onClick={() => void seen(items.map((x) => x.id))}
            >
              Đã xem tất cả
            </button>
          )}
        </span>
      </div>
      <ul>
        {items.slice(0, 5).map((n) => {
          const t = ownerAlertText(n)
          return (
            <li key={n.id}>
              <span>
                {t.title}
                {t.detail ? ` — ${t.detail}` : ''} · {formatDateTime(n.createdAt)}
              </span>
              {t.to && (
                <button type="button" className="w-cancel-alert__link" onClick={() => void open(n)}>
                  Xem
                </button>
              )}
              {owner && (
                <button type="button" className="w-cancel-alert__link" onClick={() => void seen([n.id])}>
                  Đã xem
                </button>
              )}
            </li>
          )
        })}
        {items.length > 5 && (
          <li>
            … và {items.length - 5} việc khác — <Link to="/alerts">xem hết ở trang Cảnh báo</Link>
          </li>
        )}
      </ul>
    </div>
  )
}

/** Chuông thông báo: số chưa đọc (1 phút / lần) + bảng 8 thông báo mới nhất bằng tiếng Việt, bấm để mở chứng từ. */
function Bell() {
  const [n, setN] = useState(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<NotificationDto[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const loc = useLocation()
  const { open: openOne, branchName } = useOpenNotification()
  const tick = useCallback(async () => {
    try {
      const r = await api.get<{ unreadCount: number }>(
        '/api/v1/platform/notifications',
        { unread: true, limit: 1 },
        { branch: false },
      )
      setN(r.unreadCount)
    } catch {
      /* bỏ qua */
    }
  }, [])
  useEffect(() => {
    void tick()
    const t = setInterval(() => void tick(), 60_000)
    return () => clearInterval(t)
  }, [tick])
  useEffect(() => setOpen(false), [loc.pathname])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    setItems(null)
    void api
      .get<Page<NotificationDto>>('/api/v1/platform/notifications', { limit: 8 }, { branch: false })
      .then((r) => setItems(r.items))
      .catch(() => setItems([]))
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="w-bell-wrap" ref={ref}>
      <button
        type="button"
        className="w-bell"
        title="Thông báo"
        aria-label={`Thông báo (${n} chưa đọc)`}
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        <BellIcon size={18} strokeWidth={2} />
        {n > 0 && <b>{n > 99 ? '99+' : n}</b>}
      </button>
      {open && (
        <div className="w-bell-panel" role="dialog" aria-label="Thông báo mới">
          <div className="w-bell-panel__head">
            <b>Thông báo</b>
            {n > 0 && (
              <button
                type="button"
                className="w-bell-panel__link"
                onClick={async () => {
                  await api.post('/api/v1/platform/notifications/read-all', undefined, { branch: false })
                  setItems(
                    (x) => x?.map((i) => ({ ...i, readAt: i.readAt ?? new Date().toISOString() })) ?? x,
                  )
                  setN(0)
                }}
              >
                Đánh dấu đã đọc hết
              </button>
            )}
          </div>
          {items === null && <div className="w-bell-panel__empty">Đang tải…</div>}
          {items?.length === 0 && <div className="w-bell-panel__empty">Chưa có thông báo</div>}
          {items?.map((x) => {
            const t = showNotification(x, { branchName })
            return (
              <button
                type="button"
                key={x.id}
                className={`w-bell-item${x.readAt ? '' : ' is-unread'}${t.tone === 'warning' ? ' is-warning' : ''}`}
                onClick={async () => {
                  setOpen(false)
                  await openOne(x)
                  void tick()
                }}
              >
                <span className="w-bell-item__title">{t.title}</span>
                {t.detail && <span className="w-bell-item__detail">{t.detail}</span>}
                <span className="w-bell-item__time">
                  {formatDateTime(x.createdAt)}
                  {x.branchId ? ` · ${branchName(x.branchId)}` : ''}
                </span>
              </button>
            )
          })}
          <Link to="/notifications" className="w-bell-panel__all">
            Xem tất cả thông báo
          </Link>
          <Link to="/alerts" className="w-bell-panel__all">
            Cảnh báo cần chủ xem
          </Link>
        </div>
      )}
    </div>
  )
}

const NAV_ICONS: Record<string, ComponentType<{ size?: number }>> = {
  'Tổng quan': LayoutDashboard,
  'Hàng hóa': Package,
  'Đơn hàng': ClipboardList,
  'Giao dịch': ClipboardList,
  'Mua hàng': Truck,
  'Khách hàng': Users,
  'Đối tác': Users,
  'Nhân viên': IdCard,
  'Sổ quỹ': Wallet,
  'Báo cáo': BarChart3,
  'Bán online': BookOpen,
  'Thuế & Kế toán': Landmark,
}
function NavIcon({ label }: { label: string }) {
  const I = NAV_ICONS[label]
  return I ? <I size={19} /> : null
}

/** Tên trang hiện tại cho dải "Cửa hàng › nhóm › trang" ở thanh trên. */
function useCrumb(menu: MenuGroup[], settings: MenuItem[]): string[] {
  const { pathname } = useLocation()
  if (pathname === '/') return ['Tổng quan']
  let best: { len: number; crumb: string[] } = { len: 0, crumb: [] }
  const consider = (to: string, crumb: string[]) => {
    if ((pathname === to || pathname.startsWith(`${to}/`)) && to.length > best.len)
      best = { len: to.length, crumb }
  }
  for (const g of menu) {
    if (g.to) consider(g.to, [g.label])
    for (const i of g.items ?? []) consider(i.to, i.label === g.label ? [g.label] : [g.label, i.label])
  }
  for (const i of settings) consider(i.to, ['Thiết lập', i.label])
  if (pathname === '/account') return ['Tài khoản']
  if (pathname === '/notifications') return ['Thông báo']
  if (pathname === '/alerts') return ['Cảnh báo']
  return best.crumb
}

const DAY_NAMES = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
/** Ngày giờ ở thanh trên (đổi mỗi 30 giây). */
function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  const two = (n: number) => String(n).padStart(2, '0')
  return (
    <span className="w-clock">
      <i aria-hidden="true" />
      {DAY_NAMES[now.getDay()]}, {two(now.getDate())}/{two(now.getMonth() + 1)}
      <b>
        {two(now.getHours())}:{two(now.getMinutes())}
      </b>
    </span>
  )
}

/**
 * Khung màn hình quản lý (12/2026 — theo clip mẫu của chủ dự án): thanh menu dọc nổi bên trái (bấm / rê vào nhóm →
 * bảng mục mở sang phải), thanh trên dạng viên thuốc (đường dẫn trang, ngày giờ, Bán hàng, chi nhánh, thông báo,
 * tài khoản). Chuyển trang: nội dung cũ mờ đi, nội dung mới hiện dần (xem shell.css).
 */
export function Shell() {
  const s = useSession()
  const loc = useLocation()
  const nav = useNavigate()
  const posUrl = usePosUrl()
  const menu = s.me ? visibleMenu(s.can) : []
  const settings = s.me ? SETTINGS_MENU.filter((i) => !i.perm || s.can(i.perm)) : []
  const crumb = useCrumb(menu, settings)
  // Menu dọc 2 cỡ: thu nhỏ (chỉ biểu tượng) / mở rộng (biểu tượng + chữ). Nhớ theo máy.
  const [wide, setWide] = useState(() => localStorage.getItem('k.rail.wide') === '1')
  const toggleWide = () =>
    setWide((w) => {
      localStorage.setItem('k.rail.wide', w ? '0' : '1')
      return !w
    })
  /** Bấm mục chính → vào trang đầu của nhóm; bỏ focus để bảng mục con không bị ghim lại. */
  const goGroup = (e: ReactMouseEvent<HTMLButtonElement>, to: string | undefined) => {
    e.currentTarget.blur()
    if (to) void nav(to, { viewTransition: true })
  }
  // Bấm 1 mục trong bảng menu xong: bỏ focus để bảng đóng lại (bảng mở theo :focus-within).
  useEffect(() => {
    const a = document.activeElement
    if (a instanceof HTMLElement && a.closest('.w-rail, .w-account')) a.blur()
  }, [loc.pathname])
  if (s.loading)
    return (
      <div className="k-empty">
        <Spinner />
      </div>
    )
  if (!s.me) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (!s.branchId || !s.me.branches.some((b) => b.id === s.branchId))
    return <Navigate to="/choose-branch" replace />
  // S21: Chủ cửa hàng phải bật xác thực 2 lớp trước (máy chủ chặn mọi việc khác)
  if (s.me.twoFactorRequired && loc.pathname !== '/account') return <Navigate to="/account" replace />
  const inGroup = (items: MenuItem[]) =>
    items.some((i) => loc.pathname === i.to || loc.pathname.startsWith(`${i.to}/`))
  return (
    <div className={wide ? 'w-app w-app--wide' : 'w-app'}>
      <a className="k-skip" href="#noi-dung">
        Bỏ qua đến nội dung
      </a>
      <aside className="w-rail">
        <Link to="/" className="w-rail__logo" aria-label="Quản lý cửa hàng — Tổng quan" viewTransition>
          <Store size={20} />
          <span className="w-rail__brand">Quản lý cửa hàng</span>
        </Link>
        <nav className="w-nav" aria-label="Menu chính">
          {menu.map((g) =>
            g.items ? (
              <div key={g.label} className="w-nav__group">
                <button
                  className={`w-nav__btn${inGroup(g.items) ? ' active' : ''}`}
                  aria-label={g.label}
                  aria-haspopup="true"
                  onClick={(e) => goGroup(e, g.items![0]?.to)}
                >
                  <NavIcon label={g.label} />
                  <span className="w-nav__label">{g.label}</span>
                </button>
                <div className="w-nav__drop">
                  <div className="w-nav__drop-title">{g.label}</div>
                  {g.items.map((i) => (
                    <NavLink key={i.to} to={i.to} viewTransition>
                      {i.label}
                    </NavLink>
                  ))}
                </div>
              </div>
            ) : (
              <div key={g.label} className="w-nav__group">
                <NavLink to={g.to!} end className="w-nav__btn" aria-label={g.label} viewTransition>
                  <NavIcon label={g.label} />
                  <span className="w-nav__label">{g.label}</span>
                </NavLink>
                <span className="w-nav__tip" aria-hidden="true">
                  {g.label}
                </span>
              </div>
            ),
          )}
        </nav>
        {settings.length > 0 && (
          <div className="w-nav__group w-rail__foot">
            <button
              className={`w-nav__btn${inGroup(settings) ? ' active' : ''}`}
              aria-label="Thiết lập"
              aria-haspopup="true"
              onClick={(e) => goGroup(e, settings[0]?.to)}
            >
              <Settings size={18} />
              <span className="w-nav__label">Thiết lập</span>
            </button>
            <div className="w-nav__drop w-nav__drop--up">
              <div className="w-nav__drop-title">Thiết lập</div>
              {settings.map((i) => (
                <NavLink key={i.to} to={i.to} viewTransition>
                  {i.label}
                </NavLink>
              ))}
            </div>
          </div>
        )}
        <button
          type="button"
          className={`w-nav__btn w-rail__size${settings.length > 0 ? '' : ' w-rail__foot'}`}
          onClick={toggleWide}
          aria-pressed={wide}
          aria-label={wide ? 'Thu nhỏ menu' : 'Mở rộng menu'}
          title={wide ? 'Thu nhỏ menu' : 'Mở rộng menu (hiện chữ)'}
        >
          {wide ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          <span className="w-nav__label">Thu nhỏ menu</span>
        </button>
      </aside>
      <div className="w-body">
        <header className="w-top">
          {/* Vệt sáng chạy ngang mép dưới thanh trên mỗi lần đổi trang (key đổi → chạy lại) */}
          <div className="w-crumb">
            <span className="w-crumb__home">Cửa hàng</span>
            {crumb.map((c, i) => (
              <span key={c + i} className={i === crumb.length - 1 ? 'w-crumb__here' : undefined}>
                <ChevronRight size={13} aria-hidden="true" />
                {c}
              </span>
            ))}
          </div>
          <Clock />
          <div className="w-right">
            {s.can('sales.invoice.create') && (
              <a
                className="w-sell"
                href={posUrl}
                onClick={(e) => {
                  e.preventDefault()
                  void openPos(posUrl, s.branchId!)
                }}
              >
                <ShoppingCart size={16} />
                Bán hàng
              </a>
            )}
            <select
              className="w-branch"
              aria-label="Chi nhánh đang làm việc"
              value={s.branchId}
              onChange={(e) => void s.switchBranch(e.target.value)}
            >
              {s.me.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                  {b.status === 'INACTIVE' ? ' (ngừng)' : ''}
                </option>
              ))}
            </select>
            <Bell />
            <div className="w-nav__group w-account">
              <button className="w-nav__btn" aria-label="Tài khoản">
                <span className="w-avatar">
                  {s.me.user.displayName.trim().charAt(0).toUpperCase() || <UserRound size={14} />}
                </span>
                <span className="w-hide-md">{s.me.user.displayName}</span>
                <ChevronDown size={14} className="w-caret" />
              </button>
              <div className="w-nav__drop w-nav__drop--right">
                <Link to="/account" viewTransition>
                  <UserRound size={15} /> Tài khoản
                </Link>
                <a
                  href="/login"
                  onClick={async (e) => {
                    e.preventDefault()
                    await s.logout()
                    nav('/login')
                  }}
                >
                  <LogOut size={15} /> Đăng xuất
                </a>
              </div>
            </div>
          </div>
        </header>
        <CancelAlerts />
        <main className="w-main" id="noi-dung" tabIndex={-1}>
          <Suspense
            fallback={
              <div className="k-empty">
                <Spinner />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
