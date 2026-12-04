/**
 * Lọc HTML mẫu in (rà bảo mật 04/12/2026): mẫu do người dùng sửa được chạy trong trang app khi in → bỏ mọi thứ chạy được mã
 * (thẻ script / khung / nhúng, thuộc tính on…, địa chỉ javascript: / vbscript: / data:text/html, CSS expression()).
 * Lớp chặn chính là khung in `sandbox` (không cho chạy mã — @kiot/ui printHtml); hàm này là lớp thứ hai, chạy ở máy chủ khi lưu mẫu.
 * Hàm THUẦN, không dùng DOM.
 */
const DANGEROUS_BLOCK =
  /<(script|iframe|frame|frameset|object|embed|applet|noscript|template)\b[\s\S]*?<\/\1\s*>/gi
const DANGEROUS_TAG =
  /<\/?(script|iframe|frame|frameset|object|embed|applet|base|link|form|noscript|template)\b[^>]*>/gi
/** Chỉ <meta charset> được giữ; <meta http-equiv=refresh…> chuyển trang. */
const META_HTTP = /<meta\b[^>]*http-equiv[^>]*>/gi
const EVENT_ATTR = /\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi
const BAD_URL_ATTR =
  /\s+(href|src|xlink:href|action|formaction|data|background|poster)\s*=\s*("\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*'|(?:javascript|vbscript):[^\s>]*)/gi
const CSS_EXPR = /expression\s*\(|javascript\s*:|-moz-binding/gi

export function sanitizeTemplateHtml(html: string): string {
  let out = html
  // Lặp tới khi không đổi (chặn kiểu lồng "<scr<script>ipt>").
  for (let i = 0; i < 5; i++) {
    const next = out
      .replace(DANGEROUS_BLOCK, '')
      .replace(DANGEROUS_TAG, '')
      .replace(META_HTTP, '')
      .replace(EVENT_ATTR, '')
      .replace(BAD_URL_ATTR, '')
      .replace(CSS_EXPR, '')
    if (next === out) break
    out = next
  }
  return out
}
