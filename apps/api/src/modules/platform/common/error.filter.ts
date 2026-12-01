/** Đổi mọi lỗi thành ErrorBody { code, message, details } (hợp đồng mục 5–6). */
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common'
import { DomainError, type ErrorBody, type ErrorCode } from '@kiot/contracts'

interface Res {
  status(n: number): Res
  json(b: unknown): void
  headersSent?: boolean
}

const HTTP_TO_CODE: Record<number, [ErrorCode, string]> = {
  400: ['VALIDATION_FAILED', 'Dữ liệu không hợp lệ'],
  401: ['UNAUTHENTICATED', 'Chưa đăng nhập'],
  403: ['PERMISSION_DENIED', 'Không có quyền'],
  404: ['NOT_FOUND', 'Không tìm thấy'],
  409: ['VERSION_CONFLICT', 'Dữ liệu đã bị người khác thay đổi'],
}

export function toErrorBody(e: unknown): { status: number; body: ErrorBody } {
  if (e instanceof DomainError)
    return { status: e.httpStatus, body: { code: e.code, message: e.message, details: e.details } }
  if (e instanceof HttpException) {
    const st = e.getStatus()
    const [code, message] = HTTP_TO_CODE[st] ?? ['INTERNAL_ERROR', 'Lỗi hệ thống']
    return { status: HTTP_TO_CODE[st] ? st : 500, body: { code, message } }
  }
  // Lỗi đọc thân lệnh của Express (body-parser): JSON hỏng, quá lớn… — không phải lỗi hệ thống.
  const bp = e as { type?: string; status?: number }
  if (typeof bp?.type === 'string' && /^(entity|request|charset|encoding)\./.test(bp.type)) {
    if (bp.type === 'entity.too.large')
      return {
        status: 413,
        body: {
          code: 'VALIDATION_FAILED',
          message: 'Dữ liệu gửi lên quá lớn — chia nhỏ phiếu rồi gửi lại',
        },
      }
    return {
      status: 400,
      body: { code: 'VALIDATION_FAILED', message: 'Dữ liệu gửi lên không đúng định dạng' },
    }
  }
  const pgCode = (e as { code?: string })?.code
  if (pgCode === '23505')
    return {
      status: 422,
      body: {
        code: 'DUPLICATE_VALUE',
        message: 'Giá trị đã tồn tại (trùng mã / tên / số điện thoại)',
        details: { constraint: (e as { constraint?: string }).constraint },
      },
    }
  if (pgCode === '23503')
    return {
      status: 422,
      body: {
        code: 'ENTITY_IN_USE',
        message: 'Dữ liệu tham chiếu không tồn tại hoặc đang được dùng',
        details: { constraint: (e as { constraint?: string }).constraint },
      },
    }
  if (pgCode === '22P02' || pgCode === '23514' || pgCode === '22007' || pgCode === '22008')
    return { status: 400, body: { code: 'VALIDATION_FAILED', message: 'Dữ liệu không hợp lệ' } }
  return { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Lỗi hệ thống' } }
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost): void {
    const { status, body } = toErrorBody(e)
    if (status >= 500) console.error('[api] lỗi:', e)
    const res = host.switchToHttp().getResponse<Res>()
    if (res.headersSent) return
    res.status(status).json(body)
  }
}
