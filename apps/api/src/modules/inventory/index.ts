/** Giao diện công khai của module inventory (S14). Module khác CHỈ import từ file này. */
export { InventoryModule } from './inventory.module'
export { StocktakesService } from './stocktakes.service'
export { IssuesService } from './issues.service'
export { stocktakeHandler, type StocktakeDoc } from './stocktake.handler'
export { disposalHandler, internalIssueHandler, type IssueDoc, type IssueKind } from './issue.handler'
export { TransfersService } from './transfers.service'
export { transferSendHandler, transferReceiveHandler, type TransferDoc } from './transfer.handler'
export {
  NegativeAlertsService,
  type NegativeAlertDto,
  type NegativeAlertStatus,
} from './negative-alerts.service'
