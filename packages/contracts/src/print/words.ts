/** Đọc số tiền VNĐ thành chữ ("Một trăm hai mươi nghìn đồng") — làm trên CHUỖI chữ số, không dùng number. */
const DIGIT = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const UNIT = ['', ' nghìn', ' triệu', ' tỷ']

function readTriple(t: string, full: boolean): string {
  const [h, c, u] = t
    .padStart(3, '0')
    .split('')
    .map((d) => d.charCodeAt(0) - 48) as [number, number, number]
  const parts: string[] = []
  if (full || h > 0) parts.push(`${DIGIT[h]} trăm`)
  if (c === 0) {
    if (u > 0 && (full || h > 0)) parts.push('linh')
  } else if (c === 1) parts.push('mười')
  else parts.push(`${DIGIT[c]} mươi`)
  if (u > 0) {
    if (u === 1 && c > 1) parts.push('mốt')
    else if (u === 5 && c > 0) parts.push('lăm')
    else if (u === 4 && c > 1) parts.push('tư')
    else parts.push(DIGIT[u]!)
  }
  return parts.join(' ')
}

/** "120000" → "Một trăm hai mươi nghìn đồng". Số lẻ (phần sau dấu chấm) bị bỏ. Âm → "Âm …". */
export function moneyToWords(amount: string): string {
  let s = amount.trim()
  const neg = s.startsWith('-')
  if (neg) s = s.slice(1)
  s = (s.split('.')[0] ?? '').replace(/^0+/, '')
  if (!/^\d*$/.test(s)) return ''
  if (s === '') return 'Không đồng'
  const groups: string[] = []
  for (let i = s.length; i > 0; i -= 3) groups.unshift(s.slice(Math.max(0, i - 3), i))
  const words: string[] = []
  groups.forEach((g, i) => {
    const pos = groups.length - 1 - i
    if (/^0+$/.test(g)) {
      if (pos > 0 && pos % 3 === 0 && words.length) words.push('tỷ')
      return
    }
    const unit = pos % 3 === 0 && pos > 0 ? ' tỷ' : UNIT[pos % 3]!
    words.push(readTriple(g, i > 0) + unit)
  })
  const text = words
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/(tỷ )+tỷ/g, 'tỷ')
    .trim()
  const out = `${neg ? 'âm ' : ''}${text} đồng`
  return out.charAt(0).toUpperCase() + out.slice(1)
}
