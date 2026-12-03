import { Navigate, useNavigate } from 'react-router'
import { Badge, Card, Spinner } from '@kiot/ui'
import { useSession } from '../lib/session'

export function ChooseBranchPage() {
  const s = useSession()
  const nav = useNavigate()
  if (s.loading)
    return (
      <div className="k-empty">
        <Spinner />
      </div>
    )
  if (!s.me) return <Navigate to="/login" replace />
  return (
    <div className="w-login" style={{ maxWidth: 520, paddingTop: '12vh' }}>
      <Card>
        <h1>Chọn chi nhánh làm việc</h1>
        <div className="w-list">
          {s.me.branches.map((b) => (
            <button
              key={b.id}
              onClick={async () => {
                await s.switchBranch(b.id)
                nav('/', { replace: true })
              }}
            >
              <b>{b.code}</b> {b.name}
              <span style={{ flex: 1 }} />
              {b.roleName && <Badge tone="info">{b.roleName}</Badge>}
              {b.status === 'INACTIVE' && <Badge tone="danger">Ngừng</Badge>}
            </button>
          ))}
        </div>
      </Card>
    </div>
  )
}
