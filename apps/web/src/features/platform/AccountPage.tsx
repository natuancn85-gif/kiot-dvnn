import { useState } from 'react'
import { Button, Card, ErrorBanner, PageHeader, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

/** Tài khoản của tôi: đổi mật khẩu, bật xác thực 2 lớp. */
export function AccountPage() {
  const s = useSession()
  const toast = useToast()
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null)
  const [code, setCode] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const u = s.me!.user
  return (
    <div className="k-page" style={{ maxWidth: 640 }}>
      <PageHeader title="Tài khoản" />
      <ErrorBanner error={err} />
      {s.me!.twoFactorRequired && (
        <div className="k-alert k-alert--info" role="alert">
          Tài khoản Chủ cửa hàng cần bật <b>xác thực 2 lớp</b> trước khi dùng app: bấm “Bật xác thực 2 lớp”
          bên dưới, thêm khóa vào ứng dụng Google Authenticator (hoặc tương tự) trên điện thoại rồi nhập mã 6
          số.
        </div>
      )}
      <Card title={`${u.displayName} (${u.username})`}>
        <TextField
          label="Mật khẩu hiện tại"
          type="password"
          value={cur}
          onChange={setCur}
          autoComplete="current-password"
        />
        <TextField
          label="Mật khẩu mới (ít nhất 8 ký tự)"
          type="password"
          value={pw}
          onChange={setPw}
          autoComplete="new-password"
        />
        <Button
          variant="primary"
          disabled={pw.length < 8 || !cur}
          onClick={async () => {
            try {
              await api.post('/api/v1/auth/password', { currentPassword: cur, newPassword: pw })
              setPw('')
              setCur('')
              toast.success('Đã đổi mật khẩu')
            } catch (e) {
              setErr(e)
            }
          }}
        >
          Đổi mật khẩu
        </Button>
      </Card>
      <div style={{ height: 12 }} />
      <Card title="Xác thực 2 lớp">
        {u.twoFactorEnabled ? (
          <p>Đã bật. Mỗi lần đăng nhập cần mã 6 số từ ứng dụng xác thực.</p>
        ) : setup ? (
          <div>
            <p>
              Thêm tài khoản vào ứng dụng xác thực (Google Authenticator…) bằng khóa:{' '}
              <b style={{ fontFamily: 'monospace' }}>{setup.secret}</b>
            </p>
            <TextField label="Mã 6 số trong ứng dụng" value={code} onChange={setCode} inputMode="numeric" />
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await api.post('/api/v1/auth/2fa/verify', { code })
                  toast.success('Đã bật xác thực 2 lớp')
                  setSetup(null)
                  await s.reload()
                } catch (e) {
                  setErr(e)
                }
              }}
            >
              Xác nhận
            </Button>
          </div>
        ) : (
          <Button
            onClick={async () => {
              try {
                setSetup(await api.post('/api/v1/auth/2fa/setup'))
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Bật xác thực 2 lớp
          </Button>
        )}
      </Card>
    </div>
  )
}
