/**
 * Màn hình bán hàng (PWA): đăng nhập kèm mã máy → bán hàng online (S12). Bán offline ở S19.
 */
import { useCallback, useEffect, useState } from 'react'
import type { LoginResult, MeDto } from '@kiot/api-client'
import { Button, Card, ErrorBanner, TextField, ToastProvider } from '@kiot/ui'
import { api, saveDeviceCode, savedDeviceCode } from './api'
import { Sell } from './Sell'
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
      ) : me && !me.deviceId ? (
        <div className="p-login">
          <Card>
            <p>
              Máy này chưa đăng nhập kèm <b>mã máy bán</b> — cần mã máy để tải danh mục và bán hàng.
            </p>
            <Button
              onClick={async () => {
                await api.logout()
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
