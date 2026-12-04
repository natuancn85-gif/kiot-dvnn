/**
 * Khối thông tin đầu hộp chi tiết phiếu: các cặp "nhãn — giá trị" xếp 2 cặp mỗi hàng (CSS dựng thành thẻ ở `k-modal`).
 * Mục `false` / `null` / giá trị rỗng bị bỏ qua để phiếu không có ô trống. Mục `wide` chiếm cả hàng.
 */
import type { ReactNode } from 'react'
import { formatDateTime } from '@kiot/ui'
import { useSession } from './session'

export type InfoItem = { label: string; value: ReactNode; wide?: boolean }

const empty = (v: ReactNode) => v === null || v === undefined || v === false || v === ''

export function InfoGrid({ items }: { items: (InfoItem | false | null | undefined)[] }) {
  const list = items.filter((x): x is InfoItem => !!x && !empty(x.value))
  const rows: InfoItem[][] = []
  for (const it of list) {
    const last = rows[rows.length - 1]
    if (it.wide || !last || last.length === 2 || last[0]!.wide) rows.push([it])
    else last.push(it)
  }
  return (
    <table className="k-table">
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]!.label}>
            {r.map((it, i) => (
              <InfoCells key={it.label} it={it} span={r.length === 1 && i === 0 ? 3 : undefined} />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function InfoCells({ it, span }: { it: InfoItem; span?: number }) {
  return (
    <>
      <th>{it.label}</th>
      <td colSpan={span}>{it.value}</td>
    </>
  )
}

/** Tên chi nhánh theo id (từ danh sách chi nhánh của người dùng đang đăng nhập). */
export function useBranchName(): (id: string | null | undefined) => string | null {
  const s = useSession()
  return (id) => (id ? (s.me?.branches.find((b) => b.id === id)?.name ?? null) : null)
}

/** "12:29 04/12/2026" hoặc null khi trống. */
export const dt = (v: string | null | undefined) => (v ? formatDateTime(v) : null)
