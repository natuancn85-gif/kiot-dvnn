import type { CategoryNode } from '@kiot/api-client'
import { downloadText } from '@kiot/ui'
import { api } from '../../lib/api'

/** Cây nhóm hàng → danh sách phẳng có thụt lề (cho ô chọn). */
export function flattenCategories(
  nodes: CategoryNode[],
  depth = 0,
): { id: string; label: string; level: number }[] {
  return nodes.flatMap((n) => [
    { id: n.id, label: `${'— '.repeat(depth)}${n.name}`, level: n.level },
    ...flattenCategories(n.children, depth + 1),
  ])
}

export const loadCategories = () => api.get<CategoryNode[]>('/api/v1/catalog/categories')

/** Tải file có xác thực rồi lưu về máy. */
export async function saveBlob(url: string, name: string, query?: Record<string, string>) {
  const b = await api.download(url, query)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export { downloadText }
