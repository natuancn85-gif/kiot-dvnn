/**
 * App điện thoại (CR-052): lần đầu mở app hỏi địa chỉ cửa hàng (máy chủ đang chạy app), thử gọi /health rồi lưu.
 * Trang quản lý và màn hình bán hàng trong app dùng chung địa chỉ này.
 */
import { useState } from 'react'
import { Store } from 'lucide-react'
import { normalizeServer, serverBase } from '@kiot/api-client'
import { Button, Card, TextField } from '@kiot/ui'
import { changeServer } from './app-shell'

export function ServerSetupPage({ onDone }: { onDone: () => void }) {
  const [addr, setAddr] = useState(() => serverBase())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <div className="w-login-bg">
      <div className="w-login">
        <div className="w-login__brand">
          <span>
            <Store size={20} />
          </span>
          Quản lý cửa hàng
        </div>
        <Card>
          <h1>Địa chỉ cửa hàng</h1>
          <p className="w-login__sub">
            Nhập địa chỉ trang quản lý của cửa hàng (vd. <b>quanly.cuahang.vn</b>). Dữ liệu trên app và trên
            web là một.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const url = normalizeServer(addr)
              if (!url) return setErr('Địa chỉ chưa đúng. Ví dụ: quanly.cuahang.vn')
              if (!url.startsWith('https://'))
                return setErr('App chỉ kết nối địa chỉ bảo mật (bắt đầu bằng https://).')
              setBusy(true)
              setErr(null)
              try {
                const r = await fetch(`${url}/health`, { cache: 'no-store' })
                if (!r.ok) throw new Error(String(r.status))
                const problem = await changeServer(url)
                if (problem) setErr(problem)
                else onDone()
              } catch {
                setErr(
                  'Không kết nối được địa chỉ này. Kiểm tra lại địa chỉ và mạng, hoặc hỏi người cài máy chủ.',
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            {err && (
              <div className="k-alert k-alert--error" role="alert">
                {err}
              </div>
            )}
            <TextField
              label="Địa chỉ"
              value={addr}
              onChange={setAddr}
              autoFocus
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="quanly.cuahang.vn"
            />
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !addr.trim()}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {busy ? 'Đang kết nối…' : 'Tiếp tục'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}
