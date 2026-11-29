import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger'
import type { INestApplication } from '@nestjs/common'
import { AppModule } from './app.module'

export async function createApp(): Promise<{ app: INestApplication; openapi: OpenAPIObject }> {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] })
  app.enableCors()
  const config = new DocumentBuilder()
    .setTitle('kiot-dvnn API')
    .setDescription('API nội bộ app bán hàng + quản lý kho (02-api-gd1)')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build()
  const openapi = SwaggerModule.createDocument(app, config)
  SwaggerModule.setup('api/docs', app, openapi, { jsonDocumentUrl: 'api/openapi.json' })
  return { app, openapi }
}
