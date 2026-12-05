/**
 * Lọc HTML mẫu in (rà bảo mật 04/12/2026): mẫu do người dùng sửa được chạy trong trang app khi in → bỏ mọi thứ chạy được mã
 * (thẻ script / khung / nhúng, thuộc tính on…, địa chỉ javascript: / vbscript: / data:text/html, CSS expression()).
 * Lớp chặn chính là khung in `sandbox` (không cho chạy mã — @kiot/ui printHtml); hàm này là lớp thứ hai, chạy ở máy chủ khi lưu mẫu.
 * Vòng 2 (05/12/2026): xét thuộc tính theo TỪNG THẺ (tôn trọng dấu nháy — `alt=">"` không cắt ngang thẻ), bắt cả kiểu viết liền
 * `<img/onerror=…>`, giải mã ký tự (`&#115;`, `&colon;`, tab / xuống dòng chen giữa) trước khi xét địa chỉ.
 * Hàm THUẦN, không dùng DOM.
 */
const DANGEROUS_BLOCK =
  /<(script|iframe|frame|frameset|object|embed|applet|noscript|template|xmp|noembed|noframes)\b[\s\S]*?<\/\1\s*>/gi
const DANGEROUS_TAG =
  /<\/?(script|iframe|frame|frameset|object|embed|applet|base|link|form|noscript|template|xmp|noembed|noframes|portal)\b[^>]*>/gi
/** Một thẻ mở, giá trị thuộc tính trong nháy được phép chứa ">". */
const TAG = /<([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi
/** Thuộc tính: tên, rồi (tùy) = giá trị. Đứng sau khoảng trắng, "/" hoặc dấu nháy đóng giá trị trước. */
const ATTR = /([^\s"'>/=]+)(\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g
const URL_ATTRS = new Set([
  'href',
  'src',
  'xlink:href',
  'action',
  'formaction',
  'data',
  'background',
  'poster',
  'lowsrc',
  'dynsrc',
  'srcset',
  'values',
  'to',
  'from',
  'by',
  'ping',
])
const DROP_ATTRS = new Set(['srcdoc', 'http-equiv'])
const CSS_EXPR = /expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:/gi
const CSS_EXPR_1 = /expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:/i

const NAMED: Record<string, string> = {
  colon: ':',
  tab: '',
  newline: '',
  lpar: '(',
  rpar: ')',
  sol: '/',
  amp: '&',
  quot: '"',
  apos: "'",
}

/** Giải mã ký tự HTML + bỏ khoảng trắng / ký tự điều khiển — dạng trình duyệt thực sự hiểu của 1 địa chỉ. */
function normalizeUrl(v: string): string {
  return (
    v
      .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16) % 0x110000))
      .replace(/&#(\d+);?/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10) % 0x110000))
      .replace(/&([a-z]+);?/gi, (m, n: string) => NAMED[n.toLowerCase()] ?? m)
      // eslint-disable-next-line no-control-regex -- bỏ ký tự điều khiển trình duyệt tự lờ đi trong địa chỉ
      .replace(/[\x00-\x20\x7f-\xa0\u1680\u180e\u2000-\u200f\u2028\u2029\u205f\u3000\ufeff]+/g, '')
      .toLowerCase()
  )
}

const badUrl = (v: string): boolean => {
  const u = normalizeUrl(v)
  return (
    /(?:javascript|vbscript|livescript):/.test(u) || /^data:(?!image\/(?:png|jpe?g|gif|webp|bmp)[;,])/.test(u)
  )
}

const unquote = (v: string) => (v.startsWith('"') || v.startsWith("'") ? v.slice(1, -1) : v)

function cleanTag(tag: string, name: string, attrs: string): string {
  const lower = name.toLowerCase()
  // <meta http-equiv=refresh> chuyển trang; chỉ giữ <meta charset>.
  if (lower === 'meta' && /http-equiv/i.test(attrs)) return ''
  let changed = false
  const kept = attrs.replace(ATTR, (m, an: string, _eq?: string, val?: string) => {
    const a = an.toLowerCase()
    const v = val === undefined ? '' : unquote(val)
    if (
      a.startsWith('on') ||
      DROP_ATTRS.has(a) ||
      (URL_ATTRS.has(a) && val !== undefined && badUrl(v)) ||
      (a === 'style' && CSS_EXPR_1.test(normalizeUrl(v))) ||
      (a === 'attributename' && /^(?:xlink:)?href$/i.test(v.trim()))
    ) {
      changed = true
      return ''
    }
    return m
  })
  return changed ? `<${name}${kept.replace(/\s+(?=\/?$)/, '')}>` : tag
}

export function sanitizeTemplateHtml(html: string): string {
  let out = html
  // Lặp tới khi không đổi (chặn kiểu lồng "<scr<script>ipt>").
  for (let i = 0; i < 5; i++) {
    const next = out
      .replace(DANGEROUS_BLOCK, '')
      .replace(DANGEROUS_TAG, '')
      .replace(TAG, (tag, name: string, attrs: string) => cleanTag(tag, name, attrs))
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, (s) => s.replace(CSS_EXPR, ''))
    if (next === out) break
    out = next
  }
  return out
}
