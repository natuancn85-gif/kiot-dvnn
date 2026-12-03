/**
 * Màn hình bán hàng (PWA): đăng nhập kèm mã máy → bán hàng (S12). Mở lại trang lúc mất mạng (S19) → dùng thông tin
 * đăng nhập đã nhớ để bán offline tiếp.
 */
import { useCallback, useEffect, useState } from 'react'
import { ApiError, type LoginResult, type MeDto } from '@kiot/api-client'
import { Button, Card, ErrorBanner, TextField, ToastProvider } from '@kiot/ui'
import { api, saveDeviceCode, savedDeviceCode } from './api'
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

export function App() {
  const [me, setMe] = useState<MeDto | null>(null)
  const [loading, setLoading] = useState(api.isLoggedIn)
  const [err, setErr] = useState<unknown>(null)
  const load = useCallback(async () => {
    if (!api.isLoggedIn) return setLoading(false)
    try {
      let m = await api.me()
      if (!api.branchId && m.branches[0]) {
        api.setBranch(m.branches[0].id)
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
  return (
    <ToastProvider>
      {loading ? (
        <div className="k-empty">Đang tải…</div>
      ) : me && (!me.deviceId || me.twoFactorRequired) ? (
        <div className="p-login">
          <Card>
            {me.twoFactorRequired ? (
              <p>
                Tài khoản Chủ cửa hàng cần bật <b>xác thực 2 lớp</b> trước: vào trang quản lý › Tài khoản ›
                Bật xác thực 2 lớp, rồi đăng nhập lại ở đây.
              </p>
            ) : (
              <p>
                Máy này chưa đăng nhập kèm <b>mã máy bán</b> — cần mã máy để tải danh mục và bán hàng.
              </p>
            )}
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
          onLogout={async () => {
            await api.logout()
            rememberMe(null)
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
