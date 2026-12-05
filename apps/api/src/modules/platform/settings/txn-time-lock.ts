/**
 * CR-050 bước 5 (như KiotViet "Không cho phép thay đổi thời gian giao dịch"): loại chứng từ chọn trong thiết lập
 * `txn_time_locked_doc_types` không đổi được giờ — kể cả Chủ cửa hàng, cả màn hình đổi giờ lẫn chọn giờ bán khi lập hóa đơn.
 */
import { DomainError } from '@kiot/contracts'
import type { SettingsService } from './settings.service'

const NAMES: Record<string, string> = {
  HD: 'hóa đơn',
  TH: 'phiếu trả hàng',
  PN: 'phiếu nhập hàng',
  THN: 'phiếu trả hàng nhập',
  XH: 'phiếu xuất hủy',
  XD: 'phiếu xuất dùng nội bộ',
}

export async function assertTxnTimeChangeable(settings: SettingsService, docType: string): Promise<void> {
  const locked = await settings.get<string[]>('txn_time_locked_doc_types')
  if (Array.isArray(locked) && locked.includes(docType))
    throw new DomainError(
      'VALIDATION_FAILED',
      `Thiết lập cửa hàng không cho đổi thời gian giao dịch của ${NAMES[docType] ?? docType}`,
    )
}
