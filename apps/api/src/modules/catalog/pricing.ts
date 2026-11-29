/**
 * Hàm thuần cho bảng giá (02 B2): công thức, làm tròn, kiểm vòng lặp + tối đa 2 cấp công thức.
 * Không dùng number cho giá — chỉ Decimal (domain-core).
 */
import { DomainError } from '@kiot/contracts'
import { type Decimal, type UnitPrice, toD, unitPrice } from '@kiot/domain-core'

export type Rounding = 'NONE' | 'UNIT' | 'TEN' | 'HUNDRED' | 'THOUSAND' | 'TEN_THOUSAND'
export type FormulaType = 'PERCENT' | 'AMOUNT'
export type BaseSource = 'GENERAL' | 'PRICEBOOK' | 'COST' | 'LAST_PURCHASE'

const STEP: Record<Rounding, string | null> = {
  NONE: null,
  UNIT: '1',
  TEN: '10',
  HUNDRED: '100',
  THOUSAND: '1000',
  TEN_THOUSAND: '10000',
}

/** Làm tròn giá theo bước (nửa lên): 22.500 → THOUSAND → 23.000. NONE: giữ 4 số lẻ. */
export function roundPrice(x: Decimal, r: Rounding): UnitPrice {
  const step = STEP[r]
  if (!step) return unitPrice(x)
  const s = toD(step)
  return unitPrice(x.div(s).toDecimalPlaces(0).times(s))
}

/** Giá = gốc ± % hoặc ± số tiền, làm tròn; không âm. */
export function applyFormula(
  base: Decimal,
  type: FormulaType | null,
  value: Decimal | null,
  r: Rounding,
): UnitPrice {
  let p = base
  if (type && value) p = type === 'PERCENT' ? base.plus(base.times(value).div(100)) : base.plus(value)
  if (p.isNegative()) p = toD(0)
  return roundPrice(p, r)
}

export interface BookNode {
  id: string
  name: string
  baseSource: BaseSource | null
  basePriceBookId: string | null
}

/**
 * Tính cấp công thức của mọi bảng sau thay đổi:
 * cấp 0 = nhập tay; cấp 1 = lấy từ nguồn không phải công thức (giá chung, giá vốn, giá nhập cuối, bảng cấp 0);
 * cấp 2 = lấy từ bảng cấp 1. Vòng lặp hoặc cấp > 2 → VALIDATION_FAILED.
 */
export function computeLevels(books: readonly BookNode[]): Map<string, number> {
  const byId = new Map(books.map((b) => [b.id, b]))
  const level = new Map<string, number>()
  const visiting = new Set<string>()
  const visit = (id: string, path: string[]): number => {
    const known = level.get(id)
    if (known !== undefined) return known
    const b = byId.get(id)
    if (!b) throw new DomainError('VALIDATION_FAILED', 'Bảng giá gốc không tồn tại')
    if (visiting.has(id))
      throw new DomainError(
        'VALIDATION_FAILED',
        `Công thức bảng giá bị vòng lặp: ${[...path, b.name].join(' → ')}`,
      )
    visiting.add(id)
    let l = 0
    if (b.baseSource === 'PRICEBOOK' && b.basePriceBookId) l = visit(b.basePriceBookId, [...path, b.name]) + 1
    else if (b.baseSource) l = 1
    visiting.delete(id)
    if (l > 2)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Bảng "${b.name}" vượt quá 2 cấp công thức (bảng gốc đã là bảng cấp 2)`,
      )
    level.set(id, l)
    return l
  }
  for (const b of books) visit(b.id, [])
  return level
}

/** Các bảng lấy giá (trực tiếp hoặc gián tiếp) từ bảng / giá chung đã đổi — theo thứ tự cập nhật (cấp thấp trước). */
export function dependentsOf(
  books: readonly (BookNode & { autoUpdate: boolean })[],
  changed: string | 'GENERAL',
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  let frontier = [changed]
  while (frontier.length) {
    const next: string[] = []
    for (const f of frontier)
      for (const b of books) {
        const hit =
          f === 'GENERAL'
            ? b.baseSource === 'GENERAL'
            : b.baseSource === 'PRICEBOOK' && b.basePriceBookId === f
        if (hit && b.autoUpdate && !seen.has(b.id)) {
          seen.add(b.id)
          out.push(b.id)
          next.push(b.id)
        }
      }
    frontier = next
  }
  return out
}
