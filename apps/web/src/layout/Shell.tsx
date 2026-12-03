import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { Spinner } from '@kiot/ui'
import { api } from '../lib/api'
import { SETTINGS_MENU, visibleMenu } from '../lib/menu'
import { useSession } from '../lib/session'
import './shell.css'

/**
 * Địa chỉ màn hình bán hàng cho nút "Bán hàng": /cau-hinh.json (máy chủ ghi khi chạy thật — S21) → VITE_POS_URL (dev / Codespaces)
 * → chạy thật trong mạng nội bộ: cùng máy, cổng bán hàng = cổng quản lý + 1 (8080 → 8081) → Codespaces "…-5173." → "…-5174."
 * → dev: cùng máy, cổng 5174.
 */
export function guessPosUrl(
  loc: Pick<Location, 'protocol' | 'hostname' | 'port'> = window.location,
  env: string | undefined = import.meta.env.VITE_POS_URL,
): string {
  if (env) return env
  const { protocol, hostname, port } = loc
  if (port === '8080' || port === '8090') return `${protocol}//${hostname}:${Number.parseInt(port, 10) + 1}`
  if (/-5173\./.test(hostname)) return `${protocol}//${hostname.replace(/-5173\./, '-5174.')}`
  return `${protocol}//${hostname}:5174`
}

function usePosUrl(): string {
  const [url, setUrl] = useState(() => guessPosUrl())
  useEffect(() => {
    let stop = false
    fetch('/cau-hinh.json', { cache: 'no-cache' })
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : null))
      .then((c: { posUrl?: string } | null) => {
        if (!stop && c?.posUrl) setUrl(c.posUrl)
      })
      .catch(() => {})
    return () => {
      stop = true
    }
  }, [])
  return url
}

/**
 * Mở màn hình bán hàng ở thẻ mới, giữ nguyên tài khoản đang đăng nhập (KV01): xin vé 60 giây rồi gửi kèm địa chỉ
 * (phần sau dấu #, không đi qua máy chủ). Máy bán đổi vé lấy phiên riêng — không gõ lại mật khẩu, không cần mã máy.
 */
async function openPos(base: string, branchId: string) {
  const w = window.open('', '_blank')
  let url = base.replace(/\/+$/, '')
  try {
    const { token } = await api.handoff()
    url += `/#vao=${encodeURIComponent(token)}&cn=${encodeURIComponent(branchId)}`
  } catch {
    /* lỗi mạng → mở trang bán hàng thường (đăng nhập tay) */
  }
  if (w) w.location.href = url
  else window.location.href = url
}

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
      🔔{n > 0 && <b>{n}</b>}
    </Link>
  )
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
          Quản lý cửa hàng
        </Link>
        <nav className="w-nav" aria-label="Menu chính">
          {menu.map((g) =>
            g.items ? (
              <div key={g.label} className="w-nav__group">
                <button className="w-nav__btn">{g.label} ▾</button>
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
              Bán hàng
            </a>
          )}
          <select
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
                ⚙ Thiết lập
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
              {s.me.user.displayName} ▾
            </button>
            <div className="w-nav__drop" style={{ right: 0, left: 'auto' }}>
              <Link to="/account">Tài khoản</Link>
              <a
                href="/login"
                onClick={async (e) => {
                  e.preventDefault()
                  await s.logout()
                  nav('/login')
                }}
              >
                Đăng xuất
              </a>
            </div>
          </div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  )
}
