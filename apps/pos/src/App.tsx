/**
 * Màn hình bán hàng (PWA).
 * KV01 (giống KiotViet): không khai báo mã máy — máy tự đăng ký theo mã cài đặt; bấm "Bán hàng" ở trang quản lý → vào
 * thẳng (vé chuyển phiên trong địa chỉ, không gõ lại mật khẩu); đổi chi nhánh tại chỗ trên thanh trên.
 * S19: mở lại trang lúc mất mạng → dùng thông tin đăng nhập đã nhớ để bán offline tiếp.
 */
import { useCallback, useEffect, useState } from 'react'
import { ApiError, isNativeApp, type BranchOfUser, type MeDto } from '@kiot/api-client'
import { Button, Card, ErrorBanner, TextField, ToastProvider } from '@kiot/ui'
import { api, deviceName, installId } from './api'
import { flushBeforeSwitch } from './offline'
import { keepOpenRequest } from './open-request'
import { Sell } from './Sell'
import './pos.css'

const ME_KEY = 'kiot.pos.me'
const rememberMe = (m: MeDto | null) => {
  try {
    if (m) localStorage.setItem(ME_KEY, JSON.stringify(m))
    else localStorage.removeItem(ME_KEY)
  } catch {
    /* bỏ qua */
  }
}
const rememberedMe = (): MeDto | null => {
  try {
    const v = localStorage.getItem(ME_KEY)
    return v ? (JSON.parse(v) as MeDto) : null
  } catch {
    return null
  }
}

/** Vé chuyển phiên từ trang quản lý: `#vao=<vé>&cn=<chi nhánh>` — đọc 1 lần rồi xóa khỏi địa chỉ. */
function takeHandoff(): { token: string; branchId: string } | null {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash
  if (/^#(sua|chep)=/.test(hash)) {
    keepOpenRequest(new URLSearchParams(hash.slice(1)))
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    return null
  }
  if (!hash.startsWith('#vao=')) return null
  const p = new URLSearchParams(hash.slice(1))
  keepOpenRequest(p)
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  const token = p.get('vao')
  const branchId = p.get('cn')
  return token && branchId ? { token, branchId } : null
}

/** Chi nhánh mặc định: chi nhánh làm gần nhất (nếu còn quyền) → chi nhánh đầu tiên đang hoạt động. */
const pickBranch = (branches: BranchOfUser[], prefer?: string | null): string | null =>
  (prefer && branches.some((b) => b.id === prefer) ? prefer : null) ??
  branches.find((b) => b.status === 'ACTIVE')?.id ??
  branches[0]?.id ??
  null

function Login({ onDone }: { onDone: () => void }) {
  const [u, setU] = useState('')
  const [p, setP] = useState('')
  const [otp, setOtp] = useState('')
  const [needOtp, setNeedOtp] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  return (
    <div className="p-login">
      <Card>
        <h2 style={{ marginTop: 0 }}>Màn hình bán hàng</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setErr(null)
            setBusy(true)
            try {
              const prefer = api.branchId
              const r = await api.login({ username: u, password: p, otp: needOtp ? otp : undefined })
              const b = pickBranch(r.branches, prefer)
              if (!b) throw new Error('Tài khoản chưa được phân quyền ở chi nhánh nào')
              await api.posSession({ installId: installId(), branchId: b, deviceName: deviceName() })
              onDone()
            } catch (x) {
              if (x instanceof ApiError && x.code === 'TWO_FACTOR_REQUIRED') setNeedOtp(true)
              else setErr(x)
            } finally {
              setBusy(false)
            }
          }}
        >
          <ErrorBanner error={err} />
          <TextField label="Tên đăng nhập" value={u} onChange={setU} autoFocus name="username" />
          <TextField label="Mật khẩu" type="password" value={p} onChange={setP} name="password" />
          {needOtp && (
            <TextField label="Mã xác thực 2 lớp (6 số)" value={otp} onChange={setOtp} inputMode="numeric" />
          )}
          <Button
            variant="primary"
            type="submit"
            disabled={!u || !p || busy}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            Vào bán hàng
          </Button>
          {isNativeApp() && (
            <p style={{ marginTop: 12, fontSize: 13, textAlign: 'center' }}>
              <a href="/?quan-ly=1">Trang quản lý</a>
            </p>
          )}
        </form>
      </Card>
    </div>
  )
}

export function App() {
  const [me, setMe] = useState<MeDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<unknown>(null)
  const [switching, setSwitching] = useState(false)

  const load = useCallback(async () => {
    setErr(null)
    try {
      const h = takeHandoff()
      if (h) {
        // Còn hóa đơn offline của phiên cũ → gửi trước; không gửi được thì giữ chi nhánh của chúng.
        let target = h.branchId
        if (api.isLoggedIn) {
          const q = await flushBeforeSwitch()
          if (q.pending && q.branchId) target = q.branchId
        }
        await api.exchangeHandoff({
          handoffToken: h.token,
          installId: installId(),
          branchId: target,
          deviceName: deviceName(),
        })
      }
      if (!api.isLoggedIn) return
      let m = await api.me()
      if (!m.deviceId || !m.branchId) {
        // Phiên cũ không gắn máy (trước KV01) → tự đăng ký máy, không hỏi mã máy.
        const b = pickBranch(m.branches, api.branchId)
        if (!b) throw new Error('Tài khoản chưa được phân quyền ở chi nhánh nào')
        await api.posSession({ installId: installId(), branchId: b, deviceName: deviceName() })
        m = await api.me()
      }
      rememberMe(m)
      setMe(m)
    } catch (e) {
      const cached = rememberedMe()
      if (e instanceof ApiError && e.code === 'NETWORK_ERROR' && cached) setMe(cached)
      else setErr(e)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  /** Đổi chi nhánh tại chỗ: phiên mới ở chi nhánh kia (cùng máy), không đăng xuất. */
  const switchBranch = useCallback(
    async (branchId: string) => {
      if (!me || branchId === me.branchId) return
      setSwitching(true)
      try {
        const q = await flushBeforeSwitch()
        if (q.pending)
          throw new Error(
            `Còn ${q.pending} hóa đơn offline chưa gửi — kết nối mạng để gửi xong rồi mới đổi chi nhánh`,
          )
        await api.posSession({ installId: installId(), branchId, deviceName: deviceName() })
        const m = await api.me()
        rememberMe(m)
        setMe(m)
      } finally {
        setSwitching(false)
      }
    },
    [me],
  )

  return (
    <ToastProvider>
      {loading ? (
        <div className="k-empty">Đang vào bán hàng…</div>
      ) : me?.twoFactorRequired ? (
        <div className="p-login">
          <Card>
            <p>
              Tài khoản Chủ cửa hàng cần bật <b>xác thực 2 lớp</b> trước: vào trang quản lý › Tài khoản › Bật
              xác thực 2 lớp, rồi bấm lại "Bán hàng".
            </p>
            <Button
              onClick={async () => {
                await api.logout()
                rememberMe(null)
                setMe(null)
              }}
            >
              Đăng nhập lại
            </Button>
          </Card>
        </div>
      ) : me ? (
        <Sell
          key={me.branchId ?? ''}
          me={me}
          switching={switching}
          onSwitchBranch={switchBranch}
          onLogout={async () => {
            await api.logout()
            rememberMe(null)
            setMe(null)
          }}
        />
      ) : (
        <>
          <ErrorBanner error={err} />
          <Login
            onDone={() => {
              setLoading(true)
              void load()
            }}
          />
        </>
      )}
    </ToastProvider>
  )
}
