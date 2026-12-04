/**
 * Lựa chọn cho các ô lọc chọn nhiều (MultiSelect) dùng ở nhiều danh sách: bảng giá, kênh bán, người bán, nhóm hàng, kệ.
 * Mỗi hook tải 1 lần theo chi nhánh đang làm; lỗi tải → danh sách rỗng (ô lọc tự ẩn ở trang gọi).
 */
import { useEffect, useState } from 'react'
import type { MultiOption } from '@kiot/ui'
import { flattenCategories, loadCategories } from '../features/catalog/shared'
import { api } from './api'
import { useSession } from './session'

function useOptions(load: () => Promise<MultiOption[]>, deps: unknown[]): MultiOption[] {
  const [opts, setOpts] = useState<MultiOption[]>([])
  useEffect(() => {
    let live = true
    void load()
      .then((x) => live && setOpts(x))
      .catch(() => live && setOpts([]))
    return () => {
      live = false
    }
  }, deps)
  return opts
}

/** Bảng giá đang dùng + "Bảng giá chung" (giá trị `general`). */
export function usePriceBookOptions(): MultiOption[] {
  const s = useSession()
  return useOptions(
    async () => [
      { value: 'general', label: 'Bảng giá chung' },
      ...(
        await api.get<{ items: { id: string; name: string }[] }>('/api/v1/catalog/price-books', {
          status: 'ACTIVE',
        })
      ).items.map((b) => ({ value: b.id, label: b.name })),
    ],
    [s.branchId],
  )
}

/** Kênh bán. */
export function useChannelOptions(): MultiOption[] {
  const s = useSession()
  return useOptions(
    async () =>
      (await api.get<{ id: string; name: string }[]>('/api/v1/sales/sale-channels')).map((x) => ({
        value: x.id,
        label: x.name,
      })),
    [s.branchId],
  )
}

/** Người bán (nhân viên bán hàng của chi nhánh). */
export function useSellerOptions(): MultiOption[] {
  const s = useSession()
  return useOptions(
    async () =>
      (await api.get<{ id: string; name: string }[]>('/api/v1/sales/sellers')).map((x) => ({
        value: x.id,
        label: x.name,
      })),
    [s.branchId],
  )
}

/** Nhóm hàng (cây phẳng, nhóm con thụt lề). Lọc 1 nhóm gồm cả nhóm con. */
export function useCategoryOptions(): MultiOption[] {
  return useOptions(
    async () => flattenCategories(await loadCategories()).map((c) => ({ value: c.id, label: c.label })),
    [],
  )
}

/** Vị trí (kệ) — danh mục chung; lọc theo hàng đặt ở kệ đó tại chi nhánh đang làm. */
export function useShelfOptions(): MultiOption[] {
  const s = useSession()
  return useOptions(
    async () =>
      (await api.get<{ items: { id: string; name: string }[] }>('/api/v1/catalog/shelves')).items.map(
        (x) => ({
          value: x.id,
          label: x.name,
        }),
      ),
    [s.branchId],
  )
}
