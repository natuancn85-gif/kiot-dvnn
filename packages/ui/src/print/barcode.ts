/**
 * Mã vạch Code 128 (tem hàng hóa — S16). Chuỗi toàn chữ số, độ dài chẵn ≥ 4 → bộ C (gọn); còn lại → bộ B (ASCII 32–126).
 * Máy quét đọc ra đúng chuỗi gốc (kể cả mã EAN-13 in dưới dạng Code 128). Trả SVG để chèn vào mẫu in.
 */
export const CODE128_PATTERNS = [
  '212222',
  '222122',
  '222221',
  '121223',
  '121322',
  '131222',
  '122213',
  '122312',
  '132212',
  '221213',
  '221312',
  '231212',
  '112232',
  '122132',
  '122231',
  '113222',
  '123122',
  '123221',
  '223211',
  '221132',
  '221231',
  '213212',
  '223112',
  '312131',
  '311222',
  '321122',
  '321221',
  '312212',
  '322112',
  '322211',
  '212123',
  '212321',
  '232121',
  '111323',
  '131123',
  '131321',
  '112313',
  '132113',
  '132311',
  '211313',
  '231113',
  '231311',
  '112133',
  '112331',
  '132131',
  '113123',
  '113321',
  '133121',
  '313121',
  '211331',
  '231131',
  '213113',
  '213311',
  '213131',
  '311123',
  '311321',
  '331121',
  '312113',
  '312311',
  '332111',
  '314111',
  '221411',
  '431111',
  '111224',
  '111422',
  '121124',
  '121421',
  '141122',
  '141221',
  '112214',
  '112412',
  '122114',
  '122411',
  '142112',
  '142211',
  '241211',
  '221114',
  '413111',
  '241112',
  '134111',
  '111242',
  '121142',
  '121241',
  '114212',
  '124112',
  '124211',
  '411212',
  '421112',
  '421211',
  '212141',
  '214121',
  '412121',
  '111143',
  '111341',
  '131141',
  '114113',
  '114311',
  '411113',
  '411311',
  '113141',
  '114131',
  '311141',
  '411131',
  '211412',
  '211214',
  '211232',
  '2331112',
] as const
const START_B = 104
const START_C = 105
const STOP = 106

/** Dãy giá trị Code 128 (gồm mã bắt đầu + số kiểm tra + mã dừng). Ký tự ngoài ASCII 32–126 → lỗi. */
export function code128Values(text: string): number[] {
  if (!text) throw new Error('Mã vạch trống')
  const useC = /^\d+$/.test(text) && text.length % 2 === 0 && text.length >= 4
  const vals: number[] = [useC ? START_C : START_B]
  if (useC)
    for (let i = 0; i < text.length; i += 2)
      vals.push((text.charCodeAt(i) - 48) * 10 + text.charCodeAt(i + 1) - 48)
  else
    for (const ch of text) {
      const c = ch.charCodeAt(0)
      if (c < 32 || c > 126) throw new Error(`Ký tự "${ch}" không in được bằng Code 128`)
      vals.push(c - 32)
    }
  let sum = vals[0]!
  for (let i = 1; i < vals.length; i++) sum += vals[i]! * i
  vals.push(sum % 103, STOP)
  return vals
}

/** Độ rộng từng vạch / khoảng trắng (đơn vị module), bắt đầu bằng vạch đen. */
export function code128Widths(text: string): number[] {
  return code128Values(text).flatMap((v) => CODE128_PATTERNS[v]!.split('').map((d) => d.charCodeAt(0) - 48))
}

/** SVG co giãn theo khung (CSS của mẫu đặt width/height). Lề trắng 10 module mỗi bên. */
export function code128Svg(text: string, opts: { height?: number } = {}): string {
  const widths = code128Widths(text)
  const quiet = 10
  let x = quiet
  const bars: string[] = []
  widths.forEach((w, i) => {
    if (i % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${w}" height="${opts.height ?? 50}"/>`)
    x += w
  })
  const total = x + quiet
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${opts.height ?? 50}" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">${bars.join('')}</svg>`
}
