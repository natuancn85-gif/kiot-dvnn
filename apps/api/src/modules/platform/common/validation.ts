/**
 * Kiểm dữ liệu vào (class-validator). Lỗi → VALIDATION_FAILED (hợp đồng mục 6).
 * Tiền / SL / giá nhận dạng CHUỖI số thập phân (IsDecimalString) — không bao giờ number.
 */
import { type ArgumentMetadata, Injectable, type PipeTransform, ValidationPipe } from '@nestjs/common'
import { DomainError, fieldLabel } from '@kiot/contracts'
import type { ValidationError } from 'class-validator'
import { Transform } from 'class-transformer'
import { Matches, type ValidationOptions } from 'class-validator'
import { UUID_RE } from './ids'

/**
 * Câu báo lỗi mặc định của class-validator là tiếng Anh → đổi sang tiếng Việt theo loại kiểm tra (12/2026).
 * Câu đã viết sẵn bằng tiếng Việt (vd. IsDecimalString, IsUuidStr) giữ nguyên.
 */
export function viConstraint(kind: string, msg: string): string {
  if (/[À-ỹ]/.test(msg)) return msg
  const num = msg.match(/(\d+)/)?.[1] ?? ''
  switch (kind) {
    case 'isNotEmpty':
    case 'isDefined':
      return `không được để trống`
    case 'isString':
      return `phải là chữ`
    case 'isBoolean':
      return `phải là có / không`
    case 'isInt':
      return `phải là số nguyên`
    case 'isNumber':
      return `phải là số`
    case 'isArray':
      return `phải là danh sách`
    case 'isObject':
      return `sai dạng dữ liệu`
    case 'isEmail':
      return `email không hợp lệ`
    case 'isUuid':
      return `mã định danh không hợp lệ`
    case 'isIn':
    case 'isEnum':
      return `giá trị không hợp lệ`
    case 'matches':
      return `sai định dạng`
    case 'maxLength':
      return `tối đa ${num} ký tự`
    case 'minLength':
      return `tối thiểu ${num} ký tự`
    case 'max':
      return `không được lớn hơn ${num}`
    case 'min':
      return `không được nhỏ hơn ${num}`
    case 'arrayMaxSize':
      return `tối đa ${num} dòng`
    case 'arrayMinSize':
      return `cần ít nhất ${num} dòng`
    case 'whitelistValidation':
      return `trường không được phép gửi`
    case 'nestedValidation':
      return `dữ liệu bên trong không hợp lệ`
    default:
      return `không hợp lệ`
  }
}

function flatten(errs: ValidationError[], parent = ''): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const e of errs) {
    const path = parent ? `${parent}.${e.property}` : e.property
    if (e.constraints) out[path] = Object.entries(e.constraints).map(([k, m]) => viConstraint(k, m))
    if (e.children?.length) Object.assign(out, flatten(e.children, path))
  }
  return out
}

/**
 * CR-044 (thử 100 lần T7): câu báo nêu ô sai bằng tiếng Việt ("Giá bán: phải là số ≥ 0…"), không chỉ "Dữ liệu không
 * hợp lệ" + tên trường tiếng Anh. Chi tiết từng trường vẫn ở details.fields (giao diện hiện danh sách).
 */
export const validationExceptionFactory = (errs: ValidationError[]) => {
  const fields = flatten(errs)
  const parts = Object.entries(fields).flatMap(([k, msgs]) => {
    const last = k.split('.').pop() ?? k
    return msgs.map((m) => `${fieldLabel(k)}: ${m.startsWith(`${last} `) ? m.slice(last.length + 1) : m}`)
  })
  const head = parts.slice(0, 3).join('; ') + (parts.length > 3 ? ` (và ${parts.length - 3} lỗi khác)` : '')
  return new DomainError(
    'VALIDATION_FAILED',
    parts.length ? `Dữ liệu không hợp lệ — ${head}` : 'Dữ liệu không hợp lệ',
    {
      fields,
    },
  )
}

export const createValidationPipe = () =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: validationExceptionFactory,
  })

/** Chuỗi số thập phân: "12", "-3.5", "0.335". maxScale = số chữ số lẻ tối đa. */
export function IsDecimalString(
  opts: { maxScale?: number; allowNegative?: boolean } = {},
  vo?: ValidationOptions,
) {
  const scale = opts.maxScale ?? 4
  const frac = scale > 0 ? `(\\.\\d{1,${scale}})?` : ''
  const re = new RegExp(`^${opts.allowNegative ? '-?' : ''}\\d{1,15}${frac}$`)
  const sign = opts.allowNegative ? '' : ' không âm'
  const msg = scale > 0 ? `số${sign} (tối đa ${scale} số lẻ)` : `số nguyên${sign}`
  return Matches(re, { message: `$property phải là ${msg}`, ...vo })
}

export function IsUuidStr(vo?: ValidationOptions) {
  return Matches(UUID_RE, { message: '$property phải là UUID', ...vo })
}

/**
 * Bộ lọc chọn nhiều (lọc nhiều điều kiện): 1 hoặc nhiều UUID cách dấu phẩy (tối đa 100). Một UUID đơn vẫn hợp lệ
 * nên lời gọi cũ không đổi. Đọc ra mảng bằng `idList()`.
 */
export function IsUuidList(vo?: ValidationOptions) {
  return Matches(UUID_LIST_RE, { message: '$property phải là UUID (nhiều giá trị cách dấu phẩy)', ...vo })
}

/** Bộ lọc chọn nhiều giá trị trong danh sách cho trước (vd. phương thức thanh toán), cách dấu phẩy. */
export function IsInList(values: readonly string[], vo?: ValidationOptions) {
  const one = values.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return Matches(new RegExp(`^(${one})(,(${one})){0,${values.length - 1}}$`), {
    message: `$property phải là một hoặc nhiều giá trị: ${values.join(', ')}`,
    ...vo,
  })
}

const UUID_LIST_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){0,99}$/i

/** "a,b,c" → ['a','b','c'] (bỏ trùng, bỏ rỗng); trống → null (không lọc). Dùng làm tham số `= ANY($n)` trong SQL. */
export function idList(v: string | null | undefined): string[] | null {
  const xs = [
    ...new Set(
      (v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ]
  return xs.length ? xs : null
}

/** Kiểm :id trên đường dẫn (UUID mọi phiên bản, kể cả v7). */
@Injectable()
export class UuidPipe implements PipeTransform<string, string> {
  transform(v: string, meta: ArgumentMetadata): string {
    if (!UUID_RE.test(v)) throw new DomainError('VALIDATION_FAILED', `${meta.data ?? 'id'} không hợp lệ`)
    return v
  }
}

/** CR-044 (T7): bỏ khoảng trắng đầu / cuối trước khi kiểm — "   " không lọt qua @IsNotEmpty() thành tên rỗng. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
