import { useEffect, useState } from 'react'
import type { PrintTemplateDto } from '@kiot/api-client'
import { DOC_TYPES } from '@kiot/contracts'
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  SelectField,
  TextField,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

const PAPER = ['K57', 'K80', 'A5', 'A4', 'LABEL']

export function PrintTemplatesPage() {
  const s = useSession()
  const [rows, setRows] = useState<PrintTemplateDto[]>([])
  const [edit, setEdit] = useState<PrintTemplateDto | 'new' | null>(null)
  const [f, setF] = useState({
    docType: 'HD',
    name: '',
    paperSize: 'K80',
    html: '',
    isDefault: false,
    branchOnly: false,
  })
  const [err, setErr] = useState<unknown>(null)
  const load = () =>
    api
      .get<{ items: PrintTemplateDto[] }>('/api/v1/platform/print-templates')
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])
  return (
    <div className="k-page">
      <PageHeader
        title="Mẫu in"
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setErr(null)
              setEdit('new')
              setF({
                docType: 'HD',
                name: '',
                paperSize: 'K80',
                html: '',
                isDefault: false,
                branchOnly: false,
              })
            }}
          >
            + Thêm mẫu
          </Button>
        }
      />
      <ErrorBanner error={!edit ? err : null} />
      <DataTable
        id="print-templates"
        rows={rows}
        rowKey={(t) => t.id}
        onRowClick={(t) => {
          setErr(null)
          setEdit(t)
          setF({
            docType: t.docType,
            name: t.name,
            paperSize: t.paperSize,
            html: t.html,
            isDefault: t.isDefault,
            branchOnly: !!t.branchId,
          })
        }}
        columns={[
          { key: 'docType', title: 'Loại chứng từ' },
          {
            key: 'name',
            title: 'Tên mẫu',
            render: (t) => (
              <>
                {t.name} {t.isDefault && <Badge tone="info">mặc định</Badge>}
              </>
            ),
          },
          { key: 'paperSize', title: 'Khổ giấy' },
          { key: 'branchId', title: 'Phạm vi', render: (t) => (t.branchId ? 'Chi nhánh này' : 'Toàn chuỗi') },
        ]}
      />
      <Modal
        open={!!edit}
        wide
        title={edit === 'new' ? 'Thêm mẫu in' : 'Sửa mẫu in'}
        onClose={() => setEdit(null)}
        footer={
          <>
            {edit && edit !== 'new' && (
              <Button
                onClick={async () => {
                  await api.post(`/api/v1/platform/print-templates/${edit.id}/reset`)
                  setEdit(null)
                  await load()
                }}
              >
                Đặt lại mẫu gốc
              </Button>
            )}
            <Button onClick={() => setEdit(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              onClick={async () => {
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
                    await api.put(`/api/v1/platform/print-templates/${edit!.id}`, {
                      name: f.name,
                      paperSize: f.paperSize,
                      html: f.html,
                      isDefault: f.isDefault,
                    })
                  setEdit(null)
                  await load()
                } catch (e) {
                  setErr(e)
                }
              }}
            >
              Lưu
            </Button>
          </>
        }
      >
        <ErrorBanner error={err} />
        <div className="k-grid2">
          <SelectField
            label="Loại chứng từ"
            value={f.docType}
            disabled={edit !== 'new'}
            onChange={(v) => setF({ ...f, docType: v })}
            options={DOC_TYPES.map((d) => ({ value: d, label: d }))}
          />
          <SelectField
            label="Khổ giấy"
            value={f.paperSize}
            onChange={(v) => setF({ ...f, paperSize: v })}
            options={PAPER.map((p) => ({ value: p, label: p }))}
          />
          <TextField label="Tên mẫu" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <Checkbox label="Mặc định" checked={f.isDefault} onChange={(v) => setF({ ...f, isDefault: v })} />
            {edit === 'new' && (
              <Checkbox
                label="Chỉ chi nhánh này"
                checked={f.branchOnly}
                onChange={(v) => setF({ ...f, branchOnly: v })}
              />
            )}
          </div>
        </div>
        <div className="k-field">
          <label>Nội dung HTML (biến dạng {'{Ten_Bien}'}; để trống = mẫu gốc)</label>
          <textarea
            className="k-textarea"
            style={{ minHeight: 260, fontFamily: 'monospace' }}
            value={f.html}
            onChange={(e) => setF({ ...f, html: e.target.value })}
          />
        </div>
      </Modal>
    </div>
  )
}
