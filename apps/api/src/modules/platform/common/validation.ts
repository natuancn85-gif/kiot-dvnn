/**
 * Kiểm dữ liệu vào (class-validator). Lỗi → VALIDATION_FAILED (hợp đồng mục 6).
 * Tiền / SL / giá nhận dạng CHUỖI số thập phân (IsDecimalString) — không bao giờ number.
 */
import { type ArgumentMetadata, Injectable, type PipeTransform, ValidationPipe } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import type { ValidationError } from 'class-validator'
import { Matches, type ValidationOptions } from 'class-validator'
import { UUID_RE } from './ids'

function flatten(errs: ValidationError[], parent = ''): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const e of errs) {
    const path = parent ? `${parent}.${e.property}` : e.property
    if (e.constraints) out[path] = Object.values(e.constraints)
    if (e.children?.length) Object.assign(out, flatten(e.children, path))
  }
  return out
}

export const validationExceptionFactory = (errs: ValidationError[]) =>
  new DomainError('VALIDATION_FAILED', 'Dữ liệu không hợp lệ', { fields: flatten(errs) })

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
  const msg = scale > 0 ? `chuỗi số thập phân (tối đa ${scale} số lẻ)` : 'số nguyên (dạng chuỗi)'
  return Matches(re, { message: `$property phải là ${msg}`, ...vo })
}

export function IsUuidStr(vo?: ValidationOptions) {
  return Matches(UUID_RE, { message: '$property phải là UUID', ...vo })
}

/** Kiểm :id trên đường dẫn (UUID mọi phiên bản, kể cả v7). */
@Injectable()
export class UuidPipe implements PipeTransform<string, string> {
  transform(v: string, meta: ArgumentMetadata): string {
    if (!UUID_RE.test(v)) throw new DomainError('VALIDATION_FAILED', `${meta.data ?? 'id'} không hợp lệ`)
    return v
  }
}
