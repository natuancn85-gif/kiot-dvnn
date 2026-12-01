/**
 * In chứng từ trên web (S16): mẫu đang dùng của chi nhánh (Thiết lập → Mẫu in) + dữ liệu chứng từ → hộp in trình duyệt.
 */
import { useEffect, useState } from 'react'
import type { BranchDto } from '@kiot/api-client'
import type { PrintData, PrintDocType } from '@kiot/contracts'
import { Button, type ShopInfo, errorText, printDocument, useToast } from '@kiot/ui'
import { api } from './api'
import { useSession } from './session'

const cache = new Map<string, ShopInfo>()

/** Tên / địa chỉ / điện thoại chi nhánh đang làm việc (thiếu quyền xem chi nhánh → chỉ có tên). */
export function useShop(): ShopInfo {
  const s = useSession()
  const name = s.me?.branches.find((b) => b.id === s.branchId)?.name ?? ''
  const [shop, setShop] = useState<ShopInfo>(() => cache.get(s.branchId ?? '') ?? { branchName: name })
  useEffect(() => {
    if (!s.branchId) return
    const hit = cache.get(s.branchId)
    if (hit) return setShop(hit)
    setShop({ branchName: name })
    void api
      .get<BranchDto>(`/api/v1/platform/branches/${s.branchId}`)
      .then((b) => {
        const v = { branchName: b.name, address: b.address, phone: b.phone }
        cache.set(b.id, v)
        setShop(v)
      })
      .catch(() => {})
  }, [s.branchId, name])
  return shop
}

export function usePrint() {
  const shop = useShop()
  const toast = useToast()
  return {
    shop,
    print: (docType: PrintDocType, data: (shop: ShopInfo) => PrintData) =>
      printDocument(api, docType, data(shop)).catch((e) => toast.error(`In lỗi: ${errorText(e)}`)),
  }
}

/** Nút "In" dùng mẫu in của chi nhánh. */
export function PrintButton({
  docType,
  data,
  label = 'In',
}: {
  docType: PrintDocType
  data: (shop: ShopInfo) => PrintData
  label?: string
}) {
  const { print } = usePrint()
  return <Button onClick={() => void print(docType, data)}>{label}</Button>
}
