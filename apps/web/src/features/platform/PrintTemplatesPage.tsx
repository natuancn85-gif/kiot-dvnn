/**
 * Mẫu in (S05 → S16): danh sách mẫu riêng theo chi nhánh / dùng chung; sửa HTML với danh sách biến + xem trước bằng
 * dữ liệu giả; "Đặt lại mẫu gốc". Chưa có mẫu riêng → in bằng mẫu gốc (BUILTIN_TEMPLATES).
 */
import { useEffect, useMemo, useState } from 'react'
import type { PrintTemplateDto } from '@kiot/api-client'
import {
  BUILTIN_TEMPLATES,
  PAPER_SIZES,
  PRINT_DOC_NAMES,
  PRINT_DOC_TYPES,
  PRINT_VARIABLES,
  type PrintDocType,
  builtinTemplate,
  renderTemplate,
  samplePrintData,
} from '@kiot/contracts'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  SelectField,
  TextField,
  code128Svg,
  printHtml,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

const PAPER_NAMES: Record<string, string> = {
  K57: 'Cuộn K57 (58mm)',
  K80: 'Cuộn K80 (80mm)',
  A5: 'A5',
  A4: 'A4',
  LABEL: 'Tem nhãn',
}
const docName = (t: string) => PRINT_DOC_NAMES[t as PrintDocType] ?? t

/** Dữ liệu giả để xem trước (tem: thêm hình mã vạch). */
function previewData(docType: PrintDocType) {
  const d = samplePrintData(docType)
  if (docType === 'TEM')
    d.lists = {
      Dong: (d.lists?.Dong ?? []).map((r) => ({ ...r, Ma_Vach_SVG: code128Svg(r.Ma_Vach ?? '') })),
    }
  return d
}

interface Form {
  docType: PrintDocType
  name: string
  paperSize: string
  html: string
  isDefault: boolean
  branchOnly: boolean
}

export function PrintTemplatesPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<PrintTemplateDto[]>([])
  const [edit, setEdit] = useState<PrintTemplateDto | 'new' | null>(null)
  const [f, setF] = useState<Form | null>(null)
  const [reset, setReset] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const canManage = s.can('platform.print_template.update')
  const load = () =>
    api
      .get<{ items: PrintTemplateDto[] }>('/api/v1/platform/print-templates')
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])

  const startNew = (docType: PrintDocType = 'HD', paperSize?: string) => {
    const b = builtinTemplate(docType, paperSize)
    setErr(null)
    setEdit('new')
    setF({
      docType,
      name: b.name,
      paperSize: b.paperSize,
      html: b.html,
      isDefault: !rows.some((r) => r.docType === docType && r.branchId === s.branchId),
      branchOnly: true,
    })
  }
  const preview = useMemo(() => {
    if (!f) return ''
    try {
      return renderTemplate(f.html, previewData(f.docType))
    } catch (e) {
      return `<p style="color:#b00">Mẫu lỗi: ${String((e as Error).message ?? e)}</p>`
    }
  }, [f?.html, f?.docType])
  const vars = f ? PRINT_VARIABLES[f.docType] : []
  const builtinOf = (docType: string) => BUILTIN_TEMPLATES.filter((b) => b.docType === docType)

  const save = async () => {
    if (!f || !edit) return
    try {
      if (edit === 'new')
        await api.post('/api/v1/platform/print-templates', {
          docType: f.docType,
          name: f.name,
          paperSize: f.paperSize,
          html: f.html || undefined,
          isDefault: f.isDefault,
          branchId: f.branchOnly ? s.branchId : undefined,
        })
      else
        await api.put(`/api/v1/platform/print-templates/${edit.id}`, {
          name: f.name,
          paperSize: f.paperSize,
          html: f.html,
          isDefault: f.isDefault,
        })
      toast.success('Đã lưu mẫu in')
      setEdit(null)
      await load()
    } catch (e) {
      setErr(e)
    }
  }

  return (
    <div className="k-page">
      <PageHeader
        title="Mẫu in"
        actions={
          canManage && (
            <Button variant="primary" onClick={() => startNew()}>
              + Thêm mẫu
            </Button>
          )
        }
      />
      <p className="k-muted">
        Loại chứng từ chưa có mẫu riêng sẽ in bằng mẫu gốc. Mẫu "Chi nhánh này" được ưu tiên hơn mẫu dùng
        chung. Hướng dẫn cài máy in (in thẳng không hỏi, mở ngăn kéo tiền): xem tài liệu "in-an".
      </p>
      <ErrorBanner error={!edit ? err : null} />
      <DataTable
        id="print-templates"
        rows={rows}
        rowKey={(t) => t.id}
        onRowClick={(t) => {
          setErr(null)
          setEdit(t)
          setF({
            docType: t.docType as PrintDocType,
            name: t.name,
            paperSize: t.paperSize,
            html: t.html,
            isDefault: t.isDefault,
            branchOnly: !!t.branchId,
          })
        }}
        columns={[
          { key: 'docType', title: 'Loại chứng từ', render: (t) => docName(t.docType) },
          {
            key: 'name',
            title: 'Tên mẫu',
            render: (t) => (
              <>
                {t.name} {t.isDefault && <Badge tone="info">mặc định</Badge>}
              </>
            ),
          },
          { key: 'paperSize', title: 'Khổ giấy', render: (t) => PAPER_NAMES[t.paperSize] ?? t.paperSize },
          { key: 'branchId', title: 'Phạm vi', render: (t) => (t.branchId ? 'Chi nhánh này' : 'Toàn chuỗi') },
        ]}
      />
      <h3 style={{ marginTop: 20 }}>Mẫu gốc</h3>
      <table className="k-table">
        <thead>
          <tr>
            <th>Loại chứng từ</th>
            <th>Khổ có sẵn</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {PRINT_DOC_TYPES.map((t) => (
            <tr key={t}>
              <td>{docName(t)}</td>
              <td>
                {builtinOf(t)
                  .map((b) => b.paperSize)
                  .join(', ')}
              </td>
              <td style={{ textAlign: 'right' }}>
                {canManage && (
                  <Button size="sm" onClick={() => startNew(t)}>
                    Tạo mẫu riêng
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal
        open={!!edit && !!f}
        wide
        title={edit === 'new' ? 'Thêm mẫu in' : 'Sửa mẫu in'}
        onClose={() => setEdit(null)}
        footer={
          <>
            {edit && edit !== 'new' && canManage && (
              <Button onClick={() => setReset(true)}>Đặt lại mẫu gốc</Button>
            )}
            <Button onClick={() => printHtml(preview)}>In thử</Button>
            <Button onClick={() => setEdit(null)}>Bỏ qua</Button>
            {canManage && (
              <Button variant="primary" onClick={() => void save()}>
                Lưu
              </Button>
            )}
          </>
        }
      >
        {f && (
          <>
            <ErrorBanner error={err} />
            <div className="k-grid2">
              <SelectField
                label="Loại chứng từ"
                value={f.docType}
                disabled={edit !== 'new'}
                onChange={(v) => {
                  const b = builtinTemplate(v)
                  setF({
                    ...f,
                    docType: v as PrintDocType,
                    name: b.name,
                    paperSize: b.paperSize,
                    html: b.html,
                  })
                }}
                options={PRINT_DOC_TYPES.map((d) => ({ value: d, label: docName(d) }))}
              />
              <SelectField
                label="Khổ giấy"
                value={f.paperSize}
                onChange={(v) => {
                  // mẫu mới chưa sửa HTML → đổi khổ thì lấy luôn mẫu gốc của khổ đó
                  const cur = builtinTemplate(f.docType, f.paperSize)
                  const next = builtinTemplate(f.docType, v)
                  const untouched = edit === 'new' && f.html === cur.html
                  setF({ ...f, paperSize: v, ...(untouched ? { html: next.html, name: next.name } : {}) })
                }}
                options={PAPER_SIZES.map((p) => ({ value: p, label: PAPER_NAMES[p] ?? p }))}
              />
              <TextField label="Tên mẫu" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
              <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                <Checkbox
                  label="Mặc định khi in"
                  checked={f.isDefault}
                  onChange={(v) => setF({ ...f, isDefault: v })}
                />
                {edit === 'new' && (
                  <Checkbox
                    label="Chỉ chi nhánh này"
                    checked={f.branchOnly}
                    onChange={(v) => setF({ ...f, branchOnly: v })}
                  />
                )}
              </div>
            </div>
            <div className="k-print-edit">
              <div className="k-field">
                <label htmlFor="tpl-html">Nội dung mẫu (HTML)</label>
                <textarea
                  id="tpl-html"
                  className="k-textarea"
                  spellCheck={false}
                  value={f.html}
                  readOnly={!canManage}
                  onChange={(e) => setF({ ...f, html: e.target.value })}
                />
                <details>
                  <summary>Biến dùng được ({vars.length})</summary>
                  <p className="k-muted">
                    Biến viết dạng {'{Ten_Bien}'}. Lặp từng dòng: {'{Lap_Dong}…{Het_Lap_Dong}'}. Chỉ hiện khi
                    có giá trị: {'{Neu_Ten_Bien}…{Het_Neu_Ten_Bien}'}.
                  </p>
                  <table className="k-table k-table--plain">
                    <tbody>
                      {vars.map((v) => (
                        <tr key={`${v.list ?? ''}${v.key}`}>
                          <td>
                            <code>{`{${v.key}}`}</code>
                          </td>
                          <td>
                            {v.label}
                            {v.list && <span className="k-muted"> (trong {`{Lap_${v.list}}`})</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </div>
              <div className="k-field">
                <label>Xem trước (dữ liệu mẫu)</label>
                <iframe title="Xem trước mẫu in" className="k-print-preview" srcDoc={preview} sandbox="" />
              </div>
            </div>
          </>
        )}
      </Modal>
      <ConfirmDialog
        open={reset}
        title="Đặt lại mẫu gốc"
        message="Nội dung mẫu này sẽ bị thay bằng mẫu gốc của loại chứng từ và khổ giấy đang chọn."
        confirmText="Đặt lại"
        onClose={() => setReset(false)}
        onConfirm={async () => {
          setReset(false)
          if (!edit || edit === 'new') return
          try {
            await api.post(`/api/v1/platform/print-templates/${edit.id}/reset`)
            toast.success('Đã đặt lại mẫu gốc')
            setEdit(null)
            await load()
          } catch (e) {
            setErr(e)
          }
        }}
      />
    </div>
  )
}
