import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { createValidationPipe, viConstraint } from '../src/modules/platform/common/validation'

class Body {
  @IsString() @IsNotEmpty() name!: string
  @IsString() @MaxLength(5) code!: string
}

describe('Câu báo lỗi kiểm dữ liệu bằng tiếng Việt (12/2026)', () => {
  it('đổi câu mặc định tiếng Anh theo loại kiểm tra, giữ câu đã là tiếng Việt', () => {
    expect(viConstraint('isNotEmpty', 'name should not be empty')).toBe('không được để trống')
    expect(viConstraint('maxLength', 'code must be shorter than or equal to 5 characters')).toBe(
      'tối đa 5 ký tự',
    )
    expect(viConstraint('whitelistValidation', 'property x should not exist')).toBe(
      'trường không được phép gửi',
    )
    expect(viConstraint('matches', 'qty phải là chuỗi số thập phân')).toBe('qty phải là chuỗi số thập phân')
  })
  it('pipe trả VALIDATION_FAILED, không còn câu tiếng Anh', async () => {
    const pipe = createValidationPipe()
    const err = await pipe
      .transform({ name: '', code: 'ABCDEFG', extra: 1 }, { type: 'body', metatype: Body })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DomainError)
    const fields = (err as DomainError).details?.fields as Record<string, string[]>
    expect(fields.name).toContain('không được để trống')
    expect(fields.code).toEqual(['tối đa 5 ký tự'])
    expect(fields.extra).toEqual(['trường không được phép gửi'])
    expect(JSON.stringify(fields)).not.toMatch(/should|must/)
  })
})
