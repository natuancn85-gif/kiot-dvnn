/**
 * Import / export hàng hóa bằng Excel (02 B1). Import chạy trong 1 giao dịch: có lỗi → không dòng nào được ghi.
 * Trùng mã / mã vạch khác tên: STOP = báo lỗi và dừng · REPLACE_NAME = thay tên cũ bằng tên mới.
 * Không nhập tồn đầu ở đây (tồn đầu = phiếu kiểm kho đầu kỳ — S14).
 */
import { Inject, Injectable } from '@nestjs/common'
import ExcelJS from 'exceljs'
import { DomainError } from '@kiot/contracts'
import { sheetNumber, toD } from '@kiot/domain-core'
import { DB_POOL, type DbClient, type DbPool } from '../../db.provider'
import { AuditService, type AuthContext, newId, assertXlsxSafe } from '../platform'
import { PriceBookUpdater } from './price-updater'
import { type ProductInput, ProductsService, type UnitInput } from './products.service'

export const IMPORT_COLUMNS = [
  'Mã hàng',
  'Mã vạch',
  'Tên hàng',
  'Nhóm hàng',
  'Thương hiệu',
  'Loại hàng',
  'Đơn vị tính',
  'Giá bán',
  'Thuế suất VAT (%)',
  'Tồn ít nhất',
  'Tồn nhiều nhất',
  'Mô tả',
  'Đang kinh doanh',
  'Mã hàng ĐVT cơ bản',
  'Hệ số quy đổi',
] as const

export type DuplicateMode = 'STOP' | 'REPLACE_NAME'
export interface ImportResult {
  created: number
  updated: number
  rows: number
}
export interface ImportError {
  row: number
  message: string
}

interface Row {
  row: number
  code: string
  barcode: string
  name: string
  category: string
  brand: string
  type: 'GOODS' | 'SERVICE'
  unit: string
  price: string
  vat: string
  minQty: string
  maxQty: string
  description: string
  active: boolean
  baseCode: string
  conversion: string
}

const DEC = /^\d{1,15}(\.\d{1,4})?$/
const cell = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return cell(v.result as ExcelJS.CellValue)
    if ('text' in v) return String(v.text)
    if ('richText' in v) return v.richText.map((t) => t.text).join('')
    if (v instanceof Date) return v.toISOString()
  }
  return String(v).trim()
}
/** Số trong ô Excel (CR-044): ô số thật giữ phần lẻ; ô chữ chấp nhận "25.000" (dấu nghìn VN), "0,335" (phẩy thập phân). */
const num = (v: ExcelJS.CellValue | undefined): string => sheetNumber(v) ?? ''

@Injectable()
export class ProductImportExportService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly products: ProductsService,
    private readonly audit: AuditService,
    private readonly updater: PriceBookUpdater,
  ) {}

  async template(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Hàng hóa')
    ws.addRow([...IMPORT_COLUMNS])
    ws.getRow(1).font = { bold: true }
    ws.addRow([
      '',
      '8930000000017',
      'Nước suối 500ml',
      'Đồ uống>>Nước',
      'Thương hiệu A',
      'Hàng hóa',
      'Chai',
      '5000',
      '8',
      '',
      '',
      '',
      '1',
      '',
      '',
    ])
    ws.addRow([
      '',
      '',
      'Nước suối 500ml',
      'Đồ uống>>Nước',
      '',
      'Hàng hóa',
      'Thùng',
      '110000',
      '8',
      '',
      '',
      '',
      '1',
      '(mã chai ở dòng trên)',
      '24',
    ])
    ws.columns.forEach((c) => (c.width = 18))
    return Buffer.from(await wb.xlsx.writeBuffer())
  }

  async parse(buf: Buffer): Promise<{ rows: Row[]; errors: ImportError[] }> {
    assertXlsxSafe(buf)
    const wb = new ExcelJS.Workbook()
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer)
    } catch {
      throw new DomainError('VALIDATION_FAILED', 'File không đúng định dạng Excel (.xlsx)')
    }
    const ws = wb.worksheets[0]
    if (!ws) throw new DomainError('VALIDATION_FAILED', 'File không có trang dữ liệu')
    const header = (ws.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(cell)
    const idx = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c, header.indexOf(c) + 1]))
    if (!idx['Tên hàng'] || !idx['Nhóm hàng'] || !idx['Giá bán'])
      throw new DomainError(
        'VALIDATION_FAILED',
        'Thiếu cột bắt buộc (Tên hàng, Nhóm hàng, Giá bán) — dùng file mẫu',
      )
    const rows: Row[] = []
    const errors: ImportError[] = []
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n === 1) return
      const g = (c: (typeof IMPORT_COLUMNS)[number]) => (idx[c] ? cell(r.getCell(idx[c]!).value) : '')
      const numOf = (c: (typeof IMPORT_COLUMNS)[number]) => (idx[c] ? num(r.getCell(idx[c]!).value) : '')
      const name = g('Tên hàng')
      if (!name && !g('Mã hàng') && !g('Giá bán')) return
      const row: Row = {
        row: n,
        code: g('Mã hàng'),
        barcode: g('Mã vạch'),
        name,
        category: g('Nhóm hàng'),
        brand: g('Thương hiệu'),
        type: /dịch vụ/i.test(g('Loại hàng')) ? 'SERVICE' : 'GOODS',
        unit: g('Đơn vị tính'),
        price: numOf('Giá bán'),
        vat: numOf('Thuế suất VAT (%)'),
        minQty: numOf('Tồn ít nhất'),
        maxQty: numOf('Tồn nhiều nhất'),
        description: g('Mô tả'),
        active: !/^(0|không|ngừng)$/i.test(g('Đang kinh doanh')),
        baseCode: g('Mã hàng ĐVT cơ bản'),
        conversion: numOf('Hệ số quy đổi'),
      }
      const err = (m: string) => errors.push({ row: n, message: m })
      if (!row.name) err('Thiếu tên hàng')
      if (!row.category && !row.baseCode) err('Thiếu nhóm hàng')
      if (!DEC.test(row.price)) err(`Giá bán "${row.price}" không hợp lệ`)
      for (const [k, v] of [
        ['Thuế suất', row.vat],
        ['Tồn ít nhất', row.minQty],
        ['Tồn nhiều nhất', row.maxQty],
      ] as const)
        if (v && !DEC.test(v)) err(`${k} "${v}" không hợp lệ`)
      if (row.baseCode && (!DEC.test(row.conversion) || !toD(row.conversion).gt(1)))
        err('Hệ số quy đổi phải lớn hơn 1')
      if (row.category.split('>>').length > 3) err('Nhóm hàng tối đa 3 cấp')
      rows.push(row)
    })
    return { rows, errors }
  }

  private async categoryId(
    tx: DbClient,
    a: AuthContext,
    path: string,
    cache: Map<string, string>,
  ): Promise<string> {
    const parts = path
      .split('>>')
      .map((x) => x.trim())
      .filter(Boolean)
    let parent: string | null = null
    let key = ''
    for (const [i, name] of parts.entries()) {
      key += '>>' + name.toLowerCase()
      let id = cache.get(key)
      if (!id) {
        const f: { rows: { id: string }[] } = await tx.query<{ id: string }>(
          `SELECT id FROM categories WHERE parent_id IS NOT DISTINCT FROM $1 AND lower(name) = lower($2) AND deleted_at IS NULL`,
          [parent, name],
        )
        id = f.rows[0]?.id
        if (!id) {
          id = newId()
          await tx.query(
            `INSERT INTO categories(id, parent_id, name, level, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$5)`,
            [id, parent, name, i + 1, a.userId],
          )
        }
        cache.set(key, id)
      }
      parent = id
    }
    return parent!
  }

  /** `opts.updateDescription` = false (KV-054 "Cập nhật mô tả?" chọn Không): hàng đã có giữ mô tả cũ. */
  async import(
    a: AuthContext,
    buf: Buffer,
    mode: DuplicateMode,
    opts: { updateDescription?: boolean } = {},
  ): Promise<ImportResult> {
    const { rows, errors } = await this.parse(buf)
    if (!rows.length && !errors.length)
      throw new DomainError('VALIDATION_FAILED', 'File không có dòng hàng nào')
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const tx = client
      // Trùng trong file.
      const seenCode = new Map<string, number>()
      const seenBarcode = new Map<string, number>()
      for (const r of rows) {
        if (r.code) {
          const k = r.code.toLowerCase()
          if (seenCode.has(k))
            errors.push({ row: r.row, message: `Mã ${r.code} trùng với dòng ${seenCode.get(k)}` })
          else seenCode.set(k, r.row)
        }
        if (r.barcode) {
          if (seenBarcode.has(r.barcode))
            errors.push({
              row: r.row,
              message: `Mã vạch ${r.barcode} trùng với dòng ${seenBarcode.get(r.barcode)}`,
            })
          else seenBarcode.set(r.barcode, r.row)
        }
      }
      // Trùng với dữ liệu đã có: cùng mã / mã vạch nhưng khác tên.
      const codes = rows.filter((r) => r.code).map((r) => r.code)
      const barcodes = rows.filter((r) => r.barcode).map((r) => r.barcode)
      const ex = await tx.query<{
        id: string
        code: string
        barcode: string | null
        name: string
        master_unit_id: string | null
      }>(
        `SELECT id, code, barcode, name, master_unit_id FROM products WHERE deleted_at IS NULL AND (lower(code) = ANY($1::text[]) OR barcode = ANY($2::text[]))`,
        [codes.map((c) => c.toLowerCase()), barcodes],
      )
      const byCode = new Map(ex.rows.map((x) => [x.code.toLowerCase(), x]))
      const byBarcode = new Map(ex.rows.filter((x) => x.barcode).map((x) => [x.barcode!, x]))
      const existingFor = new Map<number, (typeof ex.rows)[number]>()
      for (const r of rows) {
        const hit =
          (r.code && byCode.get(r.code.toLowerCase())) || (r.barcode && byBarcode.get(r.barcode)) || undefined
        if (!hit) continue
        if (r.code && hit.code.toLowerCase() !== r.code.toLowerCase())
          errors.push({ row: r.row, message: `Mã vạch ${r.barcode} đã dùng cho hàng ${hit.code}` })
        else if (hit.name.trim().toLowerCase() !== r.name.trim().toLowerCase() && mode === 'STOP')
          errors.push({ row: r.row, message: `Mã ${hit.code} đã có với tên khác: "${hit.name}"` })
        existingFor.set(r.row, hit)
      }
      if (errors.length) {
        errors.sort((x, y) => x.row - y.row)
        throw new DomainError('VALIDATION_FAILED', `File có ${errors.length} lỗi — chưa ghi dòng nào`, {
          errors: errors.slice(0, 500),
        })
      }
      const catCache = new Map<string, string>()
      const brandCache = new Map<string, string | null>()
      const brandId = async (name: string) => {
        if (!name) return null
        const k = name.toLowerCase()
        if (brandCache.has(k)) return brandCache.get(k)!
        let id = (await tx.query(`SELECT id FROM brands WHERE lower(name) = $1 AND deleted_at IS NULL`, [k]))
          .rows[0]?.id as string | undefined
        if (!id) {
          id = newId()
          await tx.query(`INSERT INTO brands(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`, [
            id,
            name,
            a.userId,
          ])
        }
        brandCache.set(k, id)
        return id
      }
      let created = 0
      let updated = 0
      const codeToId = new Map<string, string>()
      const toInput = async (r: Row): Promise<ProductInput> => ({
        code: r.code || undefined,
        barcode: r.barcode || null,
        name: r.name,
        type: r.type,
        categoryId: await this.categoryId(tx, a, r.category, catCache),
        brandId: await brandId(r.brand),
        unitName: r.unit,
        basePrice: r.price,
        vatRateSale: r.vat || null,
        minQty: r.minQty || null,
        maxQty: r.maxQty || null,
        description: r.description || null,
      })
      // Dòng đơn vị cơ bản trước, dòng đơn vị quy đổi sau.
      for (const r of rows.filter((x) => !x.baseCode)) {
        const hit = existingFor.get(r.row)
        const input = await toInput(r)
        if (hit) {
          if (hit.master_unit_id)
            throw new DomainError(
              'VALIDATION_FAILED',
              `Dòng ${r.row}: ${hit.code} là đơn vị quy đổi — ghi mã ĐVT cơ bản`,
            )
          const cur = await this.products.get(hit.id, undefined, tx)
          await this.products.update(
            tx,
            a,
            hit.id,
            {
              ...input,
              ...(opts.updateDescription === false ? { description: cur.description } : {}),
              code: cur.code,
              attributes: undefined,
              barcodes: undefined,
              units: undefined,
            },
            { bulk: true },
          )
          if (!r.active) await this.products.setActive(tx, a, hit.id, false, undefined, { bulk: true })
          codeToId.set(cur.code.toLowerCase(), hit.id)
          updated++
        } else {
          const id = await this.products.create(tx, a, input, { bulk: true })
          if (!r.active) await this.products.setActive(tx, a, id, false, undefined, { bulk: true })
          const code = (await tx.query(`SELECT code FROM products WHERE id = $1`, [id])).rows[0]
            .code as string
          codeToId.set(code.toLowerCase(), id)
          created++
        }
      }
      for (const r of rows.filter((x) => x.baseCode)) {
        let baseId = codeToId.get(r.baseCode.toLowerCase())
        if (!baseId) {
          const b = (
            await tx.query(
              `SELECT id FROM products WHERE lower(code) = lower($1) AND deleted_at IS NULL AND master_unit_id IS NULL`,
              [r.baseCode],
            )
          ).rows[0]
          if (!b)
            throw new DomainError(
              'VALIDATION_FAILED',
              `Dòng ${r.row}: không thấy hàng đơn vị cơ bản ${r.baseCode}`,
            )
          baseId = b.id as string
        }
        const base = await this.products.get(baseId, undefined, tx)
        const hit = existingFor.get(r.row)
        const units: UnitInput[] = base.units.map((u) =>
          hit && u.id === hit.id
            ? {
                id: u.id,
                unitName: r.unit,
                conversionValue: r.conversion,
                basePrice: r.price,
                barcode: r.barcode || null,
                code: u.code,
              }
            : {
                id: u.id,
                unitName: u.unitName,
                conversionValue: u.conversionValue,
                basePrice: u.basePrice,
                barcode: u.barcode,
                code: u.code,
              },
        )
        if (!hit)
          units.push({
            unitName: r.unit,
            conversionValue: r.conversion,
            basePrice: r.price,
            barcode: r.barcode || null,
            code: r.code || undefined,
          })
        await this.products.update(
          tx,
          a,
          baseId,
          {
            ...base,
            vatCategorySale: base.vatCategorySale as ProductInput['vatCategorySale'],
            attributes: undefined,
            barcodes: undefined,
            units,
          },
          { bulk: true },
        )
        if (hit) updated++
        else created++
      }
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'CREATE',
        entityType: 'product_import',
        after: { rows: rows.length, created, updated, mode },
      })
      await this.updater.markDependents(tx, 'GENERAL')
      await client.query('COMMIT')
      this.updater.kick()
      return { created, updated, rows: rows.length }
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {})
      throw e
    } finally {
      client.release()
    }
  }

  /** Xuất hàng hóa (cùng cột với file mẫu → sửa rồi import lại được). */
  async export(ids?: string[], categoryIds: string[] | null = null): Promise<Buffer> {
    const r = await this.pool.query(
      `WITH RECURSIVE cp AS (
         SELECT id, name::text AS path FROM categories WHERE parent_id IS NULL
         UNION ALL SELECT c.id, cp.path || '>>' || c.name FROM categories c JOIN cp ON c.parent_id = cp.id)
       SELECT p.code, p.barcode, p.name, cp.path, b.name AS brand, p.type, p.unit_name, p.base_price::text AS price,
         p.vat_rate_sale::text AS vat, p.min_qty::text AS mn, p.max_qty::text AS mx, p.description, p.status,
         base.code AS base_code, p.conversion_value::text AS conv
       FROM products p JOIN cp ON cp.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id
       LEFT JOIN products base ON base.id = p.master_unit_id
       WHERE p.deleted_at IS NULL AND ($1::uuid[] IS NULL OR p.id = ANY($1) OR p.master_unit_id = ANY($1))
         AND ($2::uuid[] IS NULL OR p.category_id = ANY($2))
       ORDER BY COALESCE(base.code, p.code), p.master_unit_id NULLS FIRST, p.conversion_value`,
      [ids?.length ? ids : null, categoryIds],
    )
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Hàng hóa')
    ws.addRow([...IMPORT_COLUMNS])
    ws.getRow(1).font = { bold: true }
    const trim = (s: string | null) => (s === null ? '' : s.replace(/\.?0+$/, '').replace(/^$/, '0'))
    for (const x of r.rows)
      ws.addRow([
        x.code,
        x.barcode ?? '',
        x.name,
        x.path,
        x.brand ?? '',
        x.type === 'SERVICE' ? 'Dịch vụ' : 'Hàng hóa',
        x.unit_name,
        trim(x.price),
        x.vat ? trim(x.vat) : '',
        x.mn ? trim(x.mn) : '',
        x.mx ? trim(x.mx) : '',
        x.description ?? '',
        x.status === 'ACTIVE' ? '1' : '0',
        x.base_code ?? '',
        x.base_code ? trim(x.conv) : '',
      ])
    ws.columns.forEach((c) => (c.width = 18))
    return Buffer.from(await wb.xlsx.writeBuffer())
  }
}
