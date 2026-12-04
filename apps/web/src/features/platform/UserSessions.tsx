/**
 * CR-040 — quản lý theo tài khoản (thay màn hình Máy bán hàng): người dùng đang / đã đăng nhập ở đâu (trang quản lý
 * hay màn hình bán, chi nhánh, trình duyệt, IP, lần dùng gần nhất); đăng xuất từng nơi hoặc tất cả.
 */
import { useEffect, useState } from 'react'
import { Badge, Button, ConfirmDialog, DataTable, ErrorBanner, formatDateTime, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

export interface UserSessionDto {
  id: string
  kind: 'POS' | 'WEB'
  createdAt: string
  lastUsedAt: string
  active: boolean
  current: boolean
  ip: string | null
  userAgent: string | null
  deviceName: string | null
  branchName: string | null
}

/** Rút gọn chuỗi trình duyệt thành "Chrome trên Windows". */
export function moTaTrinhDuyet(ua: string | null): string {
  if (!ua) return ''
  const b = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Trình duyệt'
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iPhone/iPad'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : ''
  return os ? `${b} trên ${os}` : b
}

export function UserSessions({ userId, self }: { userId: string; self: boolean }) {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<UserSessionDto[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<unknown>(null)
  const [confirmAll, setConfirmAll] = useState(false)
  const load = async () => {
    setLoading(true)
    try {
      setRows((await api.get<{ items: UserSessionDto[] }>(`/api/v1/platform/users/${userId}/sessions`)).items)
    } catch (e) {
      setErr(e)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void load()
  }, [userId])
  const canRevoke = self || s.can('platform.user.update')
  const revoke = async (sid: string | null) => {
    setErr(null)
    try {
      await api.post(
        sid
          ? `/api/v1/platform/users/${userId}/sessions/${sid}/revoke`
          : `/api/v1/platform/users/${userId}/sessions/revoke-all`,
      )
      toast.success('Đã đăng xuất')
      await load()
    } catch (e) {
      setErr(e)
    }
  }
  const active = rows.filter((r) => r.active).length
  return (
    <div>
      <p className="k-muted">
        Mỗi người một tài khoản: hóa đơn, ca, báo cáo đều ghi theo tài khoản người bán, không theo máy. Đang
        đăng nhập ở <b>{active}</b> nơi.
      </p>
      <ErrorBanner error={err} />
      <DataTable
        id="user-sessions"
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        toolbar={
          canRevoke &&
          active > 0 && (
            <Button variant="danger" size="sm" onClick={() => setConfirmAll(true)}>
              Đăng xuất khỏi tất cả thiết bị
            </Button>
          )
        }
        columns={[
          {
            key: 'kind',
            title: 'Đăng nhập vào',
            render: (r) => (r.kind === 'POS' ? 'Màn hình bán hàng' : 'Trang quản lý'),
          },
          { key: 'branchName', title: 'Chi nhánh', render: (r) => r.branchName ?? '' },
          {
            key: 'device',
            title: 'Thiết bị',
            render: (r) => moTaTrinhDuyet(r.userAgent) || r.deviceName || '',
            exportValue: (r) => r.userAgent ?? '',
          },
          { key: 'ip', title: 'IP' },
          { key: 'createdAt', title: 'Đăng nhập lúc', render: (r) => formatDateTime(r.createdAt) },
          { key: 'lastUsedAt', title: 'Dùng gần nhất', render: (r) => formatDateTime(r.lastUsedAt) },
          {
            key: 'status',
            title: 'Trạng thái',
            render: (r) =>
              r.current ? (
                <Badge tone="info">Thiết bị này</Badge>
              ) : r.active ? (
                <Badge tone="success">Đang đăng nhập</Badge>
              ) : (
                <Badge>Đã đăng xuất</Badge>
              ),
          },
          {
            key: 'act',
            title: '',
            render: (r) =>
              canRevoke &&
              r.active &&
              !r.current && (
                <Button size="sm" onClick={() => revoke(r.id)}>
                  Đăng xuất
                </Button>
              ),
          },
        ]}
      />
      <ConfirmDialog
        open={confirmAll}
        title="Đăng xuất khỏi tất cả thiết bị"
        message={
          self
            ? 'Bạn sẽ bị đăng xuất ở mọi nơi, kể cả máy này.'
            : 'Người này sẽ phải đăng nhập lại ở mọi máy (hóa đơn offline chưa gửi vẫn giữ trên máy).'
        }
        danger
        onClose={() => setConfirmAll(false)}
        onConfirm={async () => {
          setConfirmAll(false)
          await revoke(null)
        }}
      />
    </div>
  )
}
