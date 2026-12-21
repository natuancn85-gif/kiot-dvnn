/**
 * KV-066 / KV-067: hàng theo đối tác (như KiotViet "Hàng bán theo khách", "Khách / nhân viên theo hàng bán", "Hàng nhập theo NCC",
 * "NCC theo hàng nhập") — mỗi dòng 1 đối tác × 1 mặt hàng. `by` = xếp theo đối tác hay theo hàng.
 */
import { useEffect, useMemo, useState } from 'react'
import { type Column, DataTable, ErrorBanner, formatMoney, formatQty } from '@kiot/ui'
import { api } from '../../lib/api'
import { SumCards, matchText, sumOf } from './report-ui'

export type PartnerDim = 'customer' | 'staff' | 'supplier'
interface Row {
  partnerKey: string
  partner: string
  productId: string
  code: string
  name: string
  qty: string
  returnQty: string
  value?: string
  returnValue?: string
  netValue?: string
}

const WHO: Record<PartnerDim, string> = {
  customer: 'Khách hàng',
  staff: 'Nhân viên',
  supplier: 'Nhà cung cấp',
}

export function PartnerProductsTable({
  dim,
  by,
  params,
  deps,
  partnerQ = '',
}: {
  dim: PartnerDim
  by: 'partner' | 'product'
  /** from, to, branchIds, q (hàng), groupId, categoryId */
  params: Record<string, string>
  deps: unknown[]
  /** lọc tên đối tác trên trình duyệt */
  partnerQ?: string
}) {
  const [d, setD] = useState<{ items: Row[]; priceHidden?: boolean } | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    let stale = false
    setErr(null)
    setLoading(true)
    void api
      .get<{ items: Row[]; priceHidden?: boolean }>('/api/v1/reports/partner-products', { ...params, dim })
      .then((x) => !stale && setD(x))
      .catch((e) => !stale && setErr(e))
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [dim, ...deps])
  const rows = useMemo(() => {
    const r = (d?.items ?? []).filter((x) => matchText(x.partner, partnerQ))
    return by === 'product'
      ? [...r].sort((a, b) => a.code.localeCompare(b.code) || a.partner.localeCompare(b.partner))
      : r
  }, [d, by, partnerQ])
  const priced = !d?.priceHidden
  const sale = dim !== 'supplier'
  const money = (key: 'value' | 'returnValue' | 'netValue', title: string, bold = false): Column<Row> => ({
    key,
    title,
    align: 'right',
    width: 130,
    render: (x) => (bold ? <b>{formatMoney(x[key])}</b> : formatMoney(x[key])),
    exportValue: (x) => x[key] ?? '',
  })
  const qty = (key: 'qty' | 'returnQty', title: string): Column<Row> => ({
    key,
    title,
    align: 'right',
    width: 90,
    render: (x) => formatQty(x[key]),
    exportValue: (x) => x[key],
  })
  const partnerCol: Column<Row> = { key: 'partner', title: WHO[dim] }
  const productCols: Column<Row>[] = [
    { key: 'code', title: 'Mã hàng', width: 120 },
    { key: 'name', title: 'Tên hàng' },
  ]
  const columns: Column<Row>[] = [
    ...(by === 'partner' ? [partnerCol, ...productCols] : [...productCols, partnerCol]),
    qty('qty', sale ? 'SL mua' : 'SL nhập'),
    ...(priced ? [money('value', sale ? 'Doanh thu' : 'Giá trị nhập')] : []),
    qty('returnQty', 'SL trả'),
    ...(priced
      ? [
          money('returnValue', 'Giá trị trả'),
          money('netValue', sale ? 'Doanh thu thuần' : 'Giá trị thuần', true),
        ]
      : []),
  ]
  return (
    <>
      <ErrorBanner error={err} />
      {priced ? (
        <SumCards
          items={[
            {
              label: sale ? 'Doanh thu' : 'Giá trị nhập',
              value: sumOf(rows, (r) => r.value),
              tone: 'neutral',
            },
            { label: 'Giá trị trả', value: sumOf(rows, (r) => r.returnValue), tone: 'bad' },
            {
              label: sale ? 'Doanh thu thuần' : 'Nhập thuần',
              value: sumOf(rows, (r) => r.netValue),
              tone: 'primary',
            },
          ]}
        />
      ) : (
        <p className="k-muted">Bạn không có quyền xem giá nhập — chỉ hiện số lượng.</p>
      )}
      <DataTable
        id={`partner-products-${dim}-${by}`}
        rows={rows}
        rowKey={(x) => `${x.partnerKey}:${x.productId}`}
        loading={loading}
        exportName={`hang-theo-${dim === 'customer' ? 'khach' : dim === 'staff' ? 'nhan-vien' : 'ncc'}`}
        empty="Không có số liệu trong kỳ"
        sums={{
          [by === 'partner' ? 'partner' : 'code']: `Tổng (${rows.length})`,
          qty: formatQty(sumOf(rows, (r) => r.qty)),
          returnQty: formatQty(sumOf(rows, (r) => r.returnQty)),
          ...(priced
            ? {
                value: formatMoney(sumOf(rows, (r) => r.value)),
                returnValue: formatMoney(sumOf(rows, (r) => r.returnValue)),
                netValue: formatMoney(sumOf(rows, (r) => r.netValue)),
              }
            : {}),
        }}
        columns={columns}
      />
      <p className="k-muted">Số lượng theo đơn vị ghi trên chứng từ. Chứng từ hủy ghi ngược ở ngày hủy.</p>
    </>
  )
}
