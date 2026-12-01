/** In ấn (S16): lấy mẫu đang dùng của chi nhánh, điền dữ liệu, mở hộp in. */
import { type PrintData, builtinTemplate, renderTemplate } from '@kiot/contracts'
import { printHtml } from './printer'

export * from './barcode'
export * from './printer'
export * from './mappers'

export interface TemplateApi {
  get<T>(path: string): Promise<T>
}
export interface ResolvedTemplate {
  id: string | null
  name: string
  paperSize: string
  html: string
}

/** Mẫu đang dùng: mẫu chọn → mặc định chi nhánh → mặc định chung → mẫu gốc. Mất mạng → mẫu gốc. */
export async function resolveTemplate(
  api: TemplateApi | null,
  docType: string,
  opts: { templateId?: string; paperSize?: string } = {},
): Promise<ResolvedTemplate> {
  if (api)
    try {
      const qs = new URLSearchParams({ docType })
      if (opts.templateId) qs.set('templateId', opts.templateId)
      if (opts.paperSize) qs.set('paperSize', opts.paperSize)
      return await api.get<ResolvedTemplate>(`/api/v1/platform/print-templates/resolve?${qs}`)
    } catch {
      /* mất mạng / thiếu quyền → mẫu gốc */
    }
  const b = builtinTemplate(docType, opts.paperSize)
  return { id: null, name: b.name, paperSize: b.paperSize, html: b.html }
}

export function renderDocument(html: string, data: PrintData): string {
  return renderTemplate(html, data)
}

/** Lấy mẫu + điền + in. */
export async function printDocument(
  api: TemplateApi | null,
  docType: string,
  data: PrintData,
  opts: { templateId?: string; paperSize?: string; html?: string } = {},
): Promise<void> {
  const html = opts.html ?? (await resolveTemplate(api, docType, opts)).html
  printHtml(renderTemplate(html, data))
}
