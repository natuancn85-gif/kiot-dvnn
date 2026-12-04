/** Người dùng của chi nhánh đang làm — cho bộ lọc "Người tạo" / "Người nhận" ở các danh sách chứng từ (H10). */
import { useEffect, useState } from 'react'
import { MultiSelect } from '@kiot/ui'
import { api } from './api'
import { useSession } from './session'

export interface BranchUser {
  id: string
  displayName: string
}

export function useBranchUsers(): BranchUser[] {
  const s = useSession()
  const [users, setUsers] = useState<BranchUser[]>([])
  useEffect(() => {
    void api
      .get<{ items: BranchUser[] }>('/api/v1/inventory/branch-users')
      .then((r) => setUsers(r.items))
      .catch(() => setUsers([]))
  }, [s.branchId])
  return users
}

/** Ô chọn người dùng cho thanh lọc ("<nhãn>: tất cả" + từng người). */
export function UserSelect({
  label,
  users,
  value,
  onChange,
}: {
  label: string
  users: BranchUser[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <select className="k-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{label}: tất cả</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.displayName}
        </option>
      ))}
    </select>
  )
}

/** Ô lọc người dùng chọn nhiều (lọc nhiều điều kiện như KiotViet): [] = tất cả. */
export function UserMultiSelect({
  label,
  users,
  value,
  onChange,
}: {
  label: string
  users: BranchUser[]
  value: string[]
  onChange: (v: string[]) => void
}) {
  return (
    <MultiSelect
      label={label}
      options={users.map((u) => ({ value: u.id, label: u.displayName }))}
      value={value}
      onChange={onChange}
    />
  )
}
