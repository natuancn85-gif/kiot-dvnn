/**
 * Hình dạng hóa đơn offline máy bán gửi lên (S19, 02-api §8). Module sync kiểm TỪNG hóa đơn bằng các lớp này
 * (hóa đơn sai hình dạng → "Hóa đơn offline lỗi", không chặn cả lô).
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { IsDecimalString, IsUuidStr, Trim } from '../platform'
import { InvoiceBody, SaleLineDto } from './sales.controller'

const MONEY = { maxScale: 0 }

export class OfflineLineDto extends SaleLineDto {
  @ApiProperty({ description: 'Giá bán máy đã dùng (sau sửa giá)' })
  @IsDecimalString({ maxScale: 4 })
  declare unitPrice: string
  @ApiProperty({ description: 'Giá theo bảng giá lúc bán (để so giá đổi)' })
  @IsDecimalString({ maxScale: 4 })
  basePrice!: string
  @ApiProperty({ description: 'Thuế suất máy đã dùng (%)' })
  @IsDecimalString({ maxScale: 2 })
  vatRate!: string
}
export class OfflineSurchargeDto {
  @ApiProperty() @IsUuidStr() surchargeTypeId!: string
  @ApiProperty({ description: 'Số tiền máy đã tính' }) @IsDecimalString(MONEY) amount!: string
}
export class OfflineComputedDto {
  @ApiProperty() @IsDecimalString(MONEY) payable!: string
  @ApiProperty() @IsDecimalString(MONEY) total!: string
  @ApiProperty() @IsDecimalString(MONEY) preTaxTotal!: string
  @ApiProperty() @IsDecimalString(MONEY) vatTotal!: string
}
export class OfflineInvoiceBodyDto extends InvoiceBody {
  @ApiProperty({ type: [OfflineLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => OfflineLineDto)
  declare lines: OfflineLineDto[]
  @ApiPropertyOptional({ type: [OfflineSurchargeDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OfflineSurchargeDto)
  declare surcharges?: OfflineSurchargeDto[]
  @ApiProperty({ enum: ['INCLUSIVE', 'EXCLUSIVE', 'NONE'] })
  @IsIn(['INCLUSIVE', 'EXCLUSIVE', 'NONE'])
  taxMode!: 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'
  @ApiProperty({ enum: ['NONE', 'HUNDRED', 'THOUSAND'] })
  @IsIn(['NONE', 'HUNDRED', 'THOUSAND'])
  cashRounding!: 'NONE' | 'HUNDRED' | 'THOUSAND'
  @ApiProperty({ type: OfflineComputedDto, description: 'Số tiền máy đã tính — máy chủ giữ nguyên' })
  @ValidateNested()
  @Type(() => OfflineComputedDto)
  computed!: OfflineComputedDto
}
export class TempCustomerDto {
  @ApiProperty({ description: 'id khách tạm máy sinh' }) @IsUuidStr() clientUuid!: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string | null
}
export class OfflineInvoiceDto {
  @ApiProperty({ description: 'client_uuid = id hóa đơn' }) @IsUuidStr() clientUuid!: string
  @ApiProperty({ description: 'Số thứ tự hóa đơn offline của máy (tăng dần)' })
  @IsInt()
  @Min(1)
  deviceSeq!: number
  @ApiProperty({ example: 'HDO-M017-000045' }) @Matches(/^HDO-M\d{3,5}-\d{1,9}$/) code!: string
  @ApiProperty({ description: 'Giờ trên máy lúc bán (ISO)' }) @IsISO8601() deviceSoldAt!: string
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Giờ máy chủ − giờ máy (ms) lần đo gần nhất',
  })
  @IsOptional()
  @IsInt()
  clockOffsetMs?: number | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Giờ máy lúc đo độ lệch (ISO)' })
  @IsOptional()
  @IsISO8601()
  clockSampledAt?: string | null
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Đồng hồ đơn điệu: ms từ lúc đo độ lệch đến lúc bán (trống = trang đã tải lại)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  monotonicElapsedMs?: number | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Mốc danh mục máy đang có (xid8)' })
  @IsOptional()
  @Matches(/^\d{1,20}$/)
  catalogTxid?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Thu ngân lúc bán; trống = người gửi' })
  @IsOptional()
  @IsUuidStr()
  cashierId?: string | null
  @ApiPropertyOptional({ type: TempCustomerDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => TempCustomerDto)
  tempCustomer?: TempCustomerDto
  @ApiProperty({ type: OfflineInvoiceBodyDto })
  @ValidateNested()
  @Type(() => OfflineInvoiceBodyDto)
  invoice!: OfflineInvoiceBodyDto
}
