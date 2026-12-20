/**
 * In chứng từ trên web (S16): mẫu đang dùng của chi nhánh (Thiết lập → Mẫu in) + dữ liệu chứng từ → hộp in trình duyệt.
 */
import { useEffect, useState } from 'react'
import type { BranchDto } from '@kiot/api-client'
import type { PrintData, PrintDocType } from '@kiot/contracts'
import { Button, Modal, type ShopInfo, errorText, printDocument, useToast } from '@kiot/ui'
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

interface TemplateChoice {
  id: string
  name: string
  paperSize: string
  isDefault: boolean
}

/**
 * Nút "In" dùng mẫu in của chi nhánh. KV-072: loại chứng từ có từ 2 mẫu đã lưu trở lên → hỏi chọn mẫu ngay lúc in
 * (mẫu mặc định đứng đầu); chỉ 1 mẫu hoặc không xem được danh sách mẫu → in luôn bằng mẫu mặc định như trước.
 */
export function PrintButton({
  docType,
  data,
  label = 'In',
}: {
  docType: PrintDocType
  data: (shop: ShopInfo) => PrintData
  label?: string
}) {
  const { shop } = usePrint()
  const toast = useToast()
  const [choices, setChoices] = useState<TemplateChoice[] | null>(null)
  const run = (templateId?: string) =>
    printDocument(api, docType, data(shop), templateId ? { templateId } : {}).catch((e) =>
      toast.error(`In lỗi: ${errorText(e)}`),
    )
  const click = async () => {
    const list = await api
      .get<{ items: TemplateChoice[] }>('/api/v1/platform/print-templates', { docType })
      .then((r) => r.items)
      .catch(() => [] as TemplateChoice[])
    if (list.length < 2) return void run()
    setChoices([...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)))
  }
  return (
    <>
      <Button onClick={() => void click()}>{label}</Button>
      {choices && (
        <Modal open title="Chọn mẫu in" onClose={() => setChoices(null)}>
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            {choices.map((t) => (
              <Button
                key={t.id}
                variant={t.isDefault ? 'primary' : 'ghost'}
                onClick={() => {
                  setChoices(null)
                  void run(t.id)
                }}
              >
                {t.name} ({t.paperSize}){t.isDefault ? ' — mặc định' : ''}
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
