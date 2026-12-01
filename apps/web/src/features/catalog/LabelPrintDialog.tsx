/**
 * In tem mã vạch (S16): hàng đã chọn + số tem mỗi hàng → mẫu "Tem mã vạch" của chi nhánh (khổ tem nhãn).
 * Mã vạch Code 128 vẽ bằng SVG (không cần phông chữ mã vạch); hàng chưa có mã vạch dùng mã hàng. Giá in = giá bán chung.
 */
import { useState } from 'react'
import type { ProductDto } from '@kiot/api-client'
import { Button, Modal, code128Svg, formatMoney, labelPrintData } from '@kiot/ui'
import { usePrint } from '../../lib/print'

export function LabelPrintDialog({ products, onClose }: { products: ProductDto[]; onClose: () => void }) {
  const { print } = usePrint()
  const [copies, setCopies] = useState<Record<string, string>>(() =>
    Object.fromEntries(products.map((p) => [p.id, '1'])),
  )
  const count = (id: string) => {
    const n = Number.parseInt(copies[id] ?? '0', 10)
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 0
  }
  const total = products.reduce((a, p) => a + count(p.id), 0)
  return (
    <Modal
      open
      wide
      title="In tem mã vạch"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!total}
            onClick={() => {
              void print('TEM', (shop) =>
                labelPrintData(
                  shop,
                  products.map((p) => ({
                    code: p.code,
                    name: p.name,
                    barcode: p.barcode,
                    price: p.basePrice,
                    unitName: p.unitName,
                    copies: count(p.id),
                  })),
                  (c) => code128Svg(c),
                ),
              )
              onClose()
            }}
          >
            In {total} tem
          </Button>
        </>
      }
    >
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
      <p className="k-muted">
        Mẫu tem sửa ở Thiết lập → Mẫu in (loại "Tem mã vạch"). Khổ giấy của máy in tem chọn trong hộp in của
        trình duyệt.
      </p>
    </Modal>
  )
}
