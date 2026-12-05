/**
 * CR-050 bước 4 — phần dưới tab "Phân quyền khác" (như KiotViet): xem khách hàng do nhân viên nào phụ trách và được làm
 * việc với nhóm hàng nào. Áp dụng cho người dùng (mọi chi nhánh). Trống = Tất cả.
 */
import { useEffect, useState } from 'react'
import type { CategoryNode, Page, UserDto } from '@kiot/api-client'
import { MultiSelect, type MultiOption } from '@kiot/ui'
import { api } from '../../lib/api'

export interface OtherScopesValue {
  customerStaffIds: string[]
  productGroupIds: string[]
}

const flat = (ns: CategoryNode[], pre = ''): MultiOption[] =>
  ns.flatMap((n) => [{ value: n.id, label: pre + n.name }, ...flat(n.children, `${pre}${n.name} › `)])

export function OtherScopes({
  userId,
  value,
  onChange,
  disabled,
}: {
  userId?: string
  value: OtherScopesValue
  onChange: (v: OtherScopesValue) => void
  disabled?: boolean
}) {
  const [users, setUsers] = useState<MultiOption[]>([])
  const [cats, setCats] = useState<MultiOption[]>([])
  useEffect(() => {
    void api
      .get<Page<UserDto>>('/api/v1/platform/users?limit=200&status=ACTIVE')
      .then((r) =>
        setUsers(
          r.items
            .filter((u) => u.id !== userId)
            .map((u) => ({ value: u.id, label: `${u.displayName} (${u.username})` })),
        ),
      )
      .catch(() => setUsers([]))
    void api
      .get<CategoryNode[]>('/api/v1/catalog/categories')
      .then((r) => setCats(flat(r)))
      .catch(() => setCats([]))
  }, [userId])
  return (
    <div className="w-perm__scopes" data-testid="perm-other-scopes">
      <div className="w-perm__scope">
        <div>
          <b>Xem khách hàng do những nhân viên nào phụ trách</b>
          <div className="k-muted">
            Dùng khi bật thiết lập “Quản lý theo người phụ trách” và có quyền “Xem khách hàng do nhân viên
            khác phụ trách” ở trên. Không chọn = Tất cả nhân viên.
          </div>
        </div>
        <fieldset disabled={disabled} className="w-perm__scope-input">
          <MultiSelect
            label="Nhân viên"
            allLabel="Tất cả nhân viên"
            options={users}
            value={value.customerStaffIds}
            onChange={(v) => onChange({ ...value, customerStaffIds: v })}
            testId="perm-customer-staff"
          />
        </fieldset>
      </div>
      <div className="w-perm__scope">
        <div>
          <b>Nhóm hàng được xem</b>
          <div className="k-muted">
            Dùng khi bật thiết lập “Phân quyền theo nhóm hàng”: chỉ thấy, tìm và bán hàng thuộc các nhóm này
            (gồm nhóm con). Không chọn = Tất cả nhóm hàng.
          </div>
        </div>
        <fieldset disabled={disabled} className="w-perm__scope-input">
          <MultiSelect
            label="Nhóm hàng"
            allLabel="Tất cả nhóm hàng"
            options={cats}
            value={value.productGroupIds}
            onChange={(v) => onChange({ ...value, productGroupIds: v })}
            testId="perm-product-groups"
          />
        </fieldset>
      </div>
    </div>
  )
}
