/** Tiện ích chung của module Nhân viên (NV1 — CR-038). */
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import type { DbClient, DbPool } from '../../db.provider'

export type Db = DbPool | DbClient

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const CLOCK_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function checkDate(v: string | null | undefined, what: string): string | null {
  if (v === null || v === undefined || v === '') return null
  if (!DATE_RE.test(v) || Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()))
    throw new DomainError('VALIDATION_FAILED', `${what} không hợp lệ (YYYY-MM-DD)`)
  return v
}

export function requireDate(v: string | null | undefined, what: string): string {
  const d = checkDate(v, what)
  if (!d) throw new DomainError('VALIDATION_FAILED', `Chọn ${what.toLowerCase()}`)
  return d
}

/** Số ngày từ a đến b (cả 2 đầu). */
export function daysBetween(a: string, b: string): number {
  // Hai mốc 00:00 UTC cách nhau đúng bội 86.400.000 ms → phép chia ra số nguyên.
  return (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000 + 1
}

/** Các ngày từ a đến b (YYYY-MM-DD) kèm thứ (0 = Chủ nhật). */
export function eachDay(a: string, b: string): { date: string; weekday: number }[] {
  const out: { date: string; weekday: number }[] = []
  for (let t = Date.parse(`${a}T00:00:00Z`); t <= Date.parse(`${b}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t)
    out.push({ date: d.toISOString().slice(0, 10), weekday: d.getUTCDay() })
  }
  return out
}

/** Chuỗi tiền VNĐ nguyên đồng ≥ 0. */
export function moneyStr(
  v: string | null | undefined,
  what: string,
  opts: { integer?: boolean; max?: string } = {},
) {
  const raw = v === null || v === undefined || v === '' ? '0' : v
  let d
  try {
    d = toD(raw)
  } catch {
    throw new DomainError('VALIDATION_FAILED', `${what} không hợp lệ`)
  }
  if (d.isNeg() || !d.isFinite()) throw new DomainError('VALIDATION_FAILED', `${what} phải ≥ 0`)
  if ((opts.integer ?? true) && !d.isInteger())
    throw new DomainError('VALIDATION_FAILED', `${what} phải là số nguyên đồng`)
  if (opts.max && d.gt(opts.max)) throw new DomainError('VALIDATION_FAILED', `${what} tối đa ${opts.max}`)
  return d.toString()
}

export async function nextCode(tx: Db, table: string, prefix: string): Promise<string> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`hr-code:${table}`])
  const r = await tx.query<{ n: string }>(
    `SELECT COALESCE(MAX(substring(code FROM '^${prefix}(\\d+)$')::int), 0) + 1 AS n FROM ${table}`,
  )
  return `${prefix}${String(r.rows[0]!.n).padStart(6, '0')}`
}

export const iso = (v: unknown) => (v ? (v as Date).toISOString() : null)
