/**
 * In tem mã vạch (S16): hàng đã chọn + số tem mỗi hàng → mẫu "Tem mã vạch" của chi nhánh (khổ tem nhãn).
 * Mã vạch Code 128 vẽ bằng SVG (không cần phông chữ mã vạch); hàng chưa có mã vạch dùng mã hàng. Giá in = giá bán chung.
 * KV-056 (như KiotViet): chọn khổ giấy có sẵn (cuộn 1 / 2 / 3 tem, A4 65 / 12 tem), chọn in giá (kèm "VND"), đơn vị tính,
 * tên cửa hàng, mã vạch hay chỉ mã hàng; ô điền chung số tem cho mọi dòng; xem trước bản in.
 */
import { useMemo, useState } from 'react'
import type { ProductDto } from '@kiot/api-client'
import { Button, Modal, code128Svg, formatMoney, labelPrintData, printHtml } from '@kiot/ui'
import { usePrint, useShop } from '../../lib/print'

/** Khổ giấy tem: kích thước 1 tem (mm), số tem mỗi hàng, lề trang. `template` = mẫu "Tem mã vạch" của cửa hàng. */
export const LABEL_PAPERS = {
  template: { label: 'Mẫu tem của cửa hàng (Thiết lập → Mẫu in)' },
  roll1: { label: 'Cuộn 1 tem 50 × 30 mm', w: 50, h: 30, cols: 1, page: '50mm 30mm', gap: 0, margin: 0 },
  roll2: {
    label: 'Cuộn 2 tem 35 × 22 mm (khổ 72 mm)',
    w: 35,
    h: 22,
    cols: 2,
    page: '72mm 22mm',
    gap: 2,
    margin: 0,
  },
  roll3: {
    label: 'Cuộn 3 tem 33 × 22 mm (khổ 104 mm)',
    w: 33,
    h: 22,
    cols: 3,
    page: '104mm 22mm',
    gap: 2,
    margin: 0,
  },
  a4_65: {
    label: 'Giấy A4 65 tem 38 × 21,2 mm',
    w: 38.1,
    h: 21.2,
    cols: 5,
    page: 'A4',
    gap: 0,
    margin: 10.7,
  },
  a4_12: { label: 'Giấy A4 12 tem 70 × 67,7 mm', w: 70, h: 67.7, cols: 3, page: 'A4', gap: 0, margin: 10 },
} as const
export type LabelPaper = keyof typeof LABEL_PAPERS

export interface LabelOptions {
  price: boolean
  unit: boolean
  shop: boolean
  barcode: boolean
}

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** HTML bản in tem theo khổ giấy có sẵn (không dùng mẫu cửa hàng). Mọi chữ đều được thoát ký tự HTML. */
export function labelSheetHtml(
  paper: Exclude<LabelPaper, 'template'>,
  items: {
    code: string
    name: string
    barcode?: string | null
    price: string
    unitName?: string | null
    copies: number
  }[],
  o: LabelOptions,
  shopName: string,
  svgOf: (code: string) => string = (c) => code128Svg(c),
): string {
  const P = LABEL_PAPERS[paper]
  const small = P.h < 25
  const cells: string[] = []
  for (const it of items) {
    const code = it.barcode || it.code
    const cell = [
      o.shop && shopName ? `<div class="s">${esc(shopName)}</div>` : '',
      `<div class="n">${esc(it.name)}</div>`,
      o.barcode
        ? `<div class="b">${svgOf(code)}</div><div class="c">${esc(code)}</div>`
        : `<div class="c big">${esc(it.code)}</div>`,
      o.price
        ? `<div class="p">${esc(formatMoney(it.price))} VND${o.unit && it.unitName ? ` / ${esc(it.unitName)}` : ''}</div>`
        : o.unit && it.unitName
          ? `<div class="p">${esc(it.unitName)}</div>`
          : '',
    ].join('')
    for (let i = 0; i < it.copies; i++) cells.push(`<div class="t">${cell}</div>`)
  }
  const fs = small ? 6.5 : 8
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>In tem</title><style>
@page{size:${P.page};margin:${P.margin}mm}
*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#000}
.g{display:grid;grid-template-columns:repeat(${P.cols},${P.w}mm);column-gap:${P.gap}mm;row-gap:0}
.t{width:${P.w}mm;height:${P.h}mm;overflow:hidden;padding:0.8mm 1mm;text-align:center;page-break-inside:avoid;
display:flex;flex-direction:column;justify-content:center;font-size:${fs}pt;line-height:1.15}
.s{font-size:${fs - 1}pt}.n{font-weight:bold;max-height:2.4em;overflow:hidden}
.b svg{width:100%;height:${small ? 6 : P.h > 40 ? 14 : 9}mm}.c{font-size:${fs - 1}pt}.c.big{font-size:${fs + 2}pt;font-weight:bold}
.p{font-weight:bold;font-size:${fs + 1}pt}
</style></head><body><div class="g">${cells.join('')}</div></body></html>`
}

export function LabelPrintDialog({ products, onClose }: { products: ProductDto[]; onClose: () => void }) {
  const { print } = usePrint()
  const shop = useShop()
  const [paper, setPaper] = useState<LabelPaper>(
    () => (localStorage.getItem('k.label.paper') as LabelPaper | null) ?? 'template',
  )
  const [o, setO] = useState<LabelOptions>({ price: true, unit: true, shop: false, barcode: true })
  const [all, setAll] = useState('')
  const [preview, setPreview] = useState(false)
  const [copies, setCopies] = useState<Record<string, string>>(() =>
    Object.fromEntries(products.map((p) => [p.id, '1'])),
  )
  const count = (id: string) => {
    const n = Number.parseInt(copies[id] ?? '0', 10)
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 0
  }
  const total = products.reduce((a, p) => a + count(p.id), 0)
  const items = products.map((p) => ({
    code: p.code,
    name: p.name,
    barcode: p.barcode,
    price: p.basePrice,
    unitName: p.unitName,
    copies: count(p.id),
  }))
  const html = useMemo(
    () => (paper === 'template' ? '' : labelSheetHtml(paper, items, o, shop.shopName || shop.branchName)),
    [paper, o, copies, shop.shopName, shop.branchName],
  )
  const doPrint = () => {
    localStorage.setItem('k.label.paper', paper)
    if (paper === 'template') void print('TEM', (sh) => labelPrintData(sh, items, (c) => code128Svg(c)))
    else printHtml(html)
    onClose()
  }
  return (
    <Modal
      open
      wide
      title="In tem mã vạch"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          {paper !== 'template' && (
            <Button disabled={!total} onClick={() => setPreview((v) => !v)}>
              {preview ? 'Ẩn bản xem' : 'Xem bản in'}
            </Button>
          )}
          <Button variant="primary" disabled={!total} onClick={doPrint}>
            In {total} tem
          </Button>
        </>
      }
    >
      <div className="k-filters" style={{ flexWrap: 'wrap' }}>
        <select
          className="k-select"
          aria-label="Khổ giấy"
          value={paper}
          onChange={(e) => setPaper(e.target.value as LabelPaper)}
        >
          {Object.entries(LABEL_PAPERS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        {paper !== 'template' &&
          (
            [
              ['barcode', 'In mã vạch'],
              ['price', 'In giá (VND)'],
              ['unit', 'In đơn vị tính'],
              ['shop', 'In tên cửa hàng'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} />
              {label}
            </label>
          ))}
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          Số tem chung
          <input
            className="k-input"
            style={{ width: 70, textAlign: 'right' }}
            inputMode="numeric"
            aria-label="Số tem cho mọi dòng"
            value={all}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '')
              setAll(v)
              if (v) setCopies(Object.fromEntries(products.map((p) => [p.id, v])))
            }}
          />
        </label>
      </div>
      <table className="k-table">
        <thead>
          <tr>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            <th>Mã vạch</th>
            <th className="k-num">Giá bán</th>
            <th className="k-num">Số tem</th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id}>
              <td>{p.code}</td>
              <td>
                {p.name} <span className="k-muted">({p.unitName})</span>
              </td>
              <td>{p.barcode || <span className="k-muted">{p.code} (mã hàng)</span>}</td>
              <td className="k-num">{formatMoney(p.basePrice)}</td>
              <td className="k-num">
                <input
                  className="k-input"
                  style={{ width: 80, textAlign: 'right' }}
                  inputMode="numeric"
                  aria-label={`Số tem ${p.code}`}
                  value={copies[p.id] ?? ''}
                  onChange={(e) => setCopies({ ...copies, [p.id]: e.target.value.replace(/\D/g, '') })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {preview && paper !== 'template' && (
        <iframe
          title="Xem bản in tem"
          sandbox=""
          srcDoc={html}
          style={{ width: '100%', height: '20rem', border: '1px solid #ddd', background: '#fff' }}
        />
      )}
      <p className="k-muted">
        Mẫu tem của cửa hàng sửa ở Thiết lập → Mẫu in (loại "Tem mã vạch"). Khổ có sẵn: trong hộp in của trình
        duyệt chọn đúng máy in tem, tỷ lệ 100%, bỏ đầu trang / chân trang.
      </p>
    </Modal>
  )
}
