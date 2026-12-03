import { Suspense, useEffect, useState, type ComponentType } from 'react'
import {
  BarChart3,
  Bell as BellIcon,
  BookOpen,
  ChevronDown,
  ClipboardList,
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
} from 'lucide-react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { Spinner } from '@kiot/ui'
import { api } from '../lib/api'
import { SETTINGS_MENU, visibleMenu } from '../lib/menu'
import { useSession } from '../lib/session'
import { guessPosUrl, openPos, usePosUrl } from '../lib/pos-link'
import './shell.css'

export { guessPosUrl }

function Bell() {
  const [n, setN] = useState(0)
  useEffect(() => {
    let stop = false
    const tick = async () => {
      try {
        const r = await api.get<{ unreadCount: number }>(
          '/api/v1/platform/notifications',
          { unread: true, limit: 1 },
          { branch: false },
        )
        if (!stop) setN(r.unreadCount)
      } catch {
        /* bỏ qua */
      }
    }
    void tick()
    const t = setInterval(tick, 60_000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [])
  return (
    <Link to="/notifications" className="w-bell" title="Thông báo" aria-label={`Thông báo (${n} chưa đọc)`}>
      <BellIcon size={18} strokeWidth={2} />
      {n > 0 && <b>{n > 99 ? '99+' : n}</b>}
    </Link>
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
  'Sổ quỹ': Wallet,
  'Báo cáo': BarChart3,
  'Bán online': BookOpen,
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
      <main className="w-main">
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
