import { useState } from 'react'
import { Check, Store } from 'lucide-react'
import { useNavigate } from 'react-router'
import { ApiError } from '@kiot/api-client'
import { Button, Card, ErrorBanner, TextField } from '@kiot/ui'
import { api } from '../lib/api'
import { goPos, usePosUrl } from '../lib/pos-link'
import { useSession } from '../lib/session'

export function LoginPage() {
  const s = useSession()
  const nav = useNavigate()
  const [username, setU] = useState('')
  const [password, setP] = useState('')
  const [otp, setOtp] = useState('')
  const [needOtp, setNeedOtp] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const posUrl = usePosUrl()
  return (
    <div className="w-login-bg">
      <section className="w-hero" aria-hidden="true">
        <div className="w-hero__eyebrow">
          <span>
            <Store size={13} />
          </span>
          Bán hàng &amp; quản lý kho cho cả chuỗi
        </div>
        <h2>
          Quản lý cửa hàng <em>nhẹ nhàng</em>, nắm rõ <em>từng con số</em>.
        </h2>
        <p>Bán hàng, kho, công nợ và sổ quỹ của mọi chi nhánh — gọn trong một màn hình, rõ ràng từng đồng.</p>
        <div className="w-hero__cards">
          <div className="w-hero__card">
            <small>Doanh thu trong tuần</small>
            <div className="w-hero__bars">
              {[42, 58, 50, 72, 100, 66, 80].map((h, i) => (
                <i key={i} style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>
          <div className="w-hero__card">
            <small>Luôn khớp sổ</small>
            <ul className="w-hero__list">
              <li>
                <Check size={14} /> Tồn kho
              </li>
              <li>
                <Check size={14} /> Công nợ
              </li>
              <li>
                <Check size={14} /> Sổ quỹ
              </li>
            </ul>
          </div>
        </div>
      </section>
      <div className="w-login">
        <div className="w-login__brand">
          <span>
            <Store size={20} />
          </span>
          Quản lý cửa hàng
        </div>
        <Card>
          <h1>Đăng nhập</h1>
          <p className="w-login__sub">Chào mừng anh chị quay lại làm việc.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              // KV-074: 2 nút như KiotViet — "Đăng nhập" vào Quản lý, "Bán hàng" vào thẳng màn hình bán.
              const toPos = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('data-to') === 'pos'
              setBusy(true)
              setErr(null)
              try {
                const r = await s.login({ username, password, otp: needOtp ? otp : undefined })
                // Như KiotViet: vào thẳng chi nhánh làm gần nhất (hoặc chi nhánh đầu tiên đang hoạt động);
                // đổi chi nhánh bằng ô chọn trên thanh trên, không phải ra ngoài chọn lại.
                if (!api.branchId) {
                  const b = r.branches.find((x) => x.status === 'ACTIVE') ?? r.branches[0]
                  if (b) await s.switchBranch(b.id)
                }
                if (toPos && api.branchId) {
                  await goPos(posUrl, api.branchId)
                  return
                }
                nav('/', { replace: true })
              } catch (x) {
                if (x instanceof ApiError && x.code === 'TWO_FACTOR_REQUIRED') setNeedOtp(true)
                else setErr(x)
              } finally {
                setBusy(false)
              }
            }}
          >
            <ErrorBanner error={err} />
            <TextField
              label="Tên đăng nhập"
              value={username}
              onChange={setU}
              autoFocus
              autoComplete="username"
              name="username"
            />
            <TextField
              label="Mật khẩu"
              type="password"
              value={password}
              onChange={setP}
              autoComplete="current-password"
              name="password"
            />
            {needOtp && (
              <TextField
                label="Mã xác thực 2 lớp (6 số)"
                value={otp}
                onChange={setOtp}
                inputMode="numeric"
                autoFocus
              />
            )}
            <Button
              variant="primary"
              type="submit"
              disabled={busy || !username || !password}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              Đăng nhập
            </Button>
            <Button
              type="submit"
              data-to="pos"
              disabled={busy || !username || !password}
              style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}
            >
              Bán hàng
            </Button>
            <p className="w-muted" style={{ marginTop: 12, fontSize: 13 }}>
              Quên mật khẩu: nhờ Chủ cửa hàng đặt lại ở Thiết lập → Người dùng.
            </p>
          </form>
        </Card>
      </div>
    </div>
  )
}
