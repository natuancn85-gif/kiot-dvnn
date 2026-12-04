import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { DateInput } from './date-picker'
import { formatDecimal, parseDecimalText } from './format'

export function Field({
  label,
  error,
  children,
  inline,
}: {
  label?: ReactNode
  error?: string
  children: ReactNode
  inline?: boolean
}) {
  return (
    <div className={'k-field' + (inline ? ' k-field--inline' : '')}>
      {label !== undefined && <label>{label}</label>}
      {children}
      {error && <span className="k-field__error">{error}</span>}
    </div>
  )
}

type BaseInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>

export function TextField({
  label,
  value,
  onChange,
  error,
  ...rest
}: BaseInput & { label?: ReactNode; value: string; onChange: (v: string) => void; error?: string }) {
  const id = useId()
  if (rest.type === 'date')
    return (
      <Field label={label === undefined ? undefined : <span id={id}>{label}</span>} error={error}>
        <DateInput
          aria-labelledby={label === undefined ? undefined : id}
          aria-label={rest['aria-label']}
          value={value}
          onChange={onChange}
          min={typeof rest.min === 'string' ? rest.min : undefined}
          max={typeof rest.max === 'string' ? rest.max : undefined}
          disabled={rest.disabled}
          clearable={!rest.required}
        />
      </Field>
    )
  return (
    <Field label={label === undefined ? undefined : <span id={id}>{label}</span>} error={error}>
      <input
        aria-labelledby={label === undefined ? undefined : id}
        className={'k-input' + (error ? ' k-input--invalid' : '')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
    </Field>
  )
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> & {
  label?: ReactNode
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  placeholder?: string
}) {
  const id = useId()
  return (
    <Field label={label === undefined ? undefined : <span id={id}>{label}</span>}>
      <select
        aria-labelledby={label === undefined ? undefined : id}
        className="k-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
  indeterminate,
  title,
}: {
  label: ReactNode
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  /** Ô "chọn một phần" (gạch ngang) — vd. nhóm quyền có vài quyền được chọn (CR-040). */
  indeterminate?: boolean
  title?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate && !checked
  }, [indeterminate, checked])
  return (
    <label
      title={title}
      style={{
        display: 'inline-flex',
        gap: 6,
        alignItems: 'center',
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-checked={indeterminate && !checked ? 'mixed' : checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}

export interface DecimalInputProps extends BaseInput {
  /** Giá trị chuẩn dạng chuỗi ("1234.5"), "" = trống. */
  value: string
  onChange: (value: string) => void
  maxScale?: number
  allowNegative?: boolean
  invalid?: boolean
}

/**
 * Ô nhập số dạng CHUỖI (không qua number): hiển thị "1.234.567,5", trả về "1234567.5".
 * Mọi ô tiền / SL / giá phải dùng MoneyInput / QtyInput / PriceInput (S06 — không tự làm ô riêng).
 */
export function DecimalInput({
  value,
  onChange,
  maxScale = 0,
  allowNegative,
  invalid,
  className,
  ...rest
}: DecimalInputProps) {
  const [text, setText] = useState(() => formatDecimal(value, maxScale))
  // Giá trị từ ngoài đổi (không phải do mình gõ) → hiển thị lại.
  useEffect(() => {
    const cur = parseDecimalText(text, maxScale, allowNegative)
    if (!cur || cur.value !== value) setText(value === '' ? '' : formatDecimal(value, maxScale))
  }, [value, maxScale])
  return (
    <input
      inputMode="decimal"
      className={
        'k-input k-input--num' + (invalid ? ' k-input--invalid' : '') + (className ? ' ' + className : '')
      }
      value={text}
      onChange={(e) => {
        const p = parseDecimalText(e.target.value, maxScale, allowNegative)
        if (!p) return // bỏ ký tự không hợp lệ
        setText(p.display)
        if (p.value !== value) onChange(p.value)
      }}
      onBlur={(e) => {
        setText(value === '' ? '' : formatDecimal(value, maxScale))
        rest.onBlur?.(e)
      }}
      {...rest}
    />
  )
}

/** Tiền VNĐ (số nguyên đồng). */
export const MoneyInput = (p: Omit<DecimalInputProps, 'maxScale'>) => <DecimalInput {...p} maxScale={0} />
/** Số lượng (tối đa 4 số lẻ — hàng cân). */
export const QtyInput = (p: Omit<DecimalInputProps, 'maxScale'> & { maxScale?: number }) => (
  <DecimalInput maxScale={4} {...p} />
)
/** Đơn giá (tối đa 4 số lẻ, thường là số nguyên). */
export const PriceInput = (p: Omit<DecimalInputProps, 'maxScale'> & { maxScale?: number }) => (
  <DecimalInput maxScale={4} {...p} />
)
/** Phần trăm (0–100, tối đa 2 số lẻ). */
export const PercentInput = (p: Omit<DecimalInputProps, 'maxScale'>) => <DecimalInput {...p} maxScale={2} />
