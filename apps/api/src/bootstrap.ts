import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger'
import type { INestApplication } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module'

export async function createApp(): Promise<{ app: INestApplication; openapi: OpenAPIObject }> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn'] })
  // S20: mặc định Express chỉ nhận thân lệnh 100 KB → phiếu nhập / kiểm kho ~1.000 dòng trở lên, lô hóa đơn offline lớn bị từ chối.
  const limit = process.env.BODY_LIMIT ?? '10mb'
  app.useBodyParser('json', { limit })
  app.useBodyParser('urlencoded', { extended: true, limit })
  // Rà bảo mật 04/12/2026 — chạy thật: trang quản lý / máy bán gọi API cùng địa chỉ (Caddy chuyển /api) → không cần CORS;
  // cần thì liệt kê ở CORS_ORIGINS (cách nhau dấu phẩy). Dev / test: mở như cũ.
  const prod = process.env.NODE_ENV === 'production'
  const origins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  if (origins.length) app.enableCors({ origin: origins })
  else if (!prod) app.enableCors()
  // IP thật của người dùng sau Caddy (proxy trong mạng nội bộ) — nhật ký + tạm khóa đăng nhập theo IP.
  app.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback, linklocal, uniquelocal')
  const config = new DocumentBuilder()
    .setTitle('kiot-dvnn API')
    .setDescription('API nội bộ app bán hàng + quản lý kho (02-api-gd1)')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build()
  const openapi = SwaggerModule.createDocument(app, config)
  // Tài liệu API chỉ mở ở dev / test, hoặc khi đặt API_DOCS=1 (không công bố bản đồ API ra Internet khi chạy thật).
  if (!prod || process.env.API_DOCS === '1')
    SwaggerModule.setup('api/docs', app, openapi, { jsonDocumentUrl: 'api/openapi.json' })
  return { app, openapi }
}
