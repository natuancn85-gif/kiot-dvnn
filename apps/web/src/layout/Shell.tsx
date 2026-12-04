import { Suspense, useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import {
  BarChart3,
  Bell as BellIcon,
  BookOpen,
  ChevronDown,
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
import { api } from '../lib/api'
import { SETTINGS_MENU, visibleMenu } from '../lib/menu'
import { useSession } from '../lib/session'
import { guessPosUrl, openPos, usePosUrl } from '../lib/pos-link'
import './shell.css'

export { guessPosUrl }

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
  return I ? <I size={16} /> : null
}

/** Khung màn hình quản lý: thanh trên (menu theo quyền, chi nhánh, Bán hàng, thông báo, tài khoản). */
export function Shell() {
  const s = useSession()
  const loc = useLocation()
  const nav = useNavigate()
  const posUrl = usePosUrl()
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
  const menu = visibleMenu(s.can)
  const settings = SETTINGS_MENU.filter((i) => !i.perm || s.can(i.perm))
  return (
    <div>
      <a className="k-skip" href="#noi-dung">
        Bỏ qua đến nội dung
      </a>
      <header className="w-top">
        <Link to="/" className="w-brand">
          <span className="w-brand__logo">
            <Store size={18} />
          </span>
          <span className="w-brand__text">Quản lý cửa hàng</span>
        </Link>
        <nav className="w-nav" aria-label="Menu chính">
          {menu.map((g) =>
            g.items ? (
              <div key={g.label} className="w-nav__group">
                <button className="w-nav__btn">
                  <NavIcon label={g.label} />
                  {g.label}
                  <ChevronDown size={14} className="w-caret" />
                </button>
                <div className="w-nav__drop">
                  {g.items.map((i) => (
                    <NavLink key={i.to} to={i.to}>
                      {i.label}
                    </NavLink>
                  ))}
                </div>
              </div>
            ) : (
              <NavLink key={g.label} to={g.to!} end className="w-nav__btn">
                <NavIcon label={g.label} />
                {g.label}
              </NavLink>
            ),
          )}
        </nav>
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
          {settings.length > 0 && (
            <div className="w-nav__group" style={{ height: 48 }}>
              <button className="w-nav__btn" aria-label="Thiết lập">
                <Settings size={16} />
                <span className="w-hide-md">Thiết lập</span>
              </button>
              <div className="w-nav__drop" style={{ right: 0, left: 'auto' }}>
                {settings.map((i) => (
                  <NavLink key={i.to} to={i.to}>
                    {i.label}
                  </NavLink>
                ))}
              </div>
            </div>
          )}
          <div className="w-nav__group" style={{ height: 48 }}>
            <button className="w-nav__btn" aria-label="Tài khoản">
              <span className="w-avatar">
                <UserRound size={14} />
              </span>
              <span className="w-hide-md">{s.me.user.displayName}</span>
              <ChevronDown size={14} className="w-caret" />
            </button>
            <div className="w-nav__drop" style={{ right: 0, left: 'auto' }}>
              <Link to="/account">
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
  )
}
