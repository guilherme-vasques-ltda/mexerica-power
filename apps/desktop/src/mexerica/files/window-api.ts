import type { BotStorageResult } from './client'
import type { BotStorageOp, StorageCapabilities, StorageQuota } from './contract'
import type { StoragePlaceOp, StoragePlaceResult } from './places'
import type { BotDeletionOp, BotDeletionResult } from '../../../shared/mexerica/bot-deletion'
import type { BotDataOp, BotDataResult } from '../bot-data/records'
import type { DriveOperation, DriveResponse } from '../drive/contract'
import type { PagesOp, PagesResult } from '../../../shared/mexerica/pages'

export type StorageWindowApi = {
  mexericaStagePage(
    id: string,
    html: Uint8Array,
    png?: ArrayBuffer | ArrayBuffer[],
  ): Promise<{ id: string; files: string[] }>
  mexericaFinishPage(id: string, keep: boolean): Promise<void>
  mexericaReportPdf(html: string): Promise<Uint8Array<ArrayBuffer>>
  mexericaBotData<Op extends BotDataOp>(op: Op): Promise<BotDataResult<Op['kind']>>
  mexericaDrive(teamId: string, op: DriveOperation): Promise<DriveResponse>
  mexericaStorageCapabilities(): Promise<StorageCapabilities>
  mexericaStorageQuota(): Promise<StorageQuota | null>
  mexericaBotStorage<Op extends BotStorageOp>(
    teamId: string | undefined,
    sessionId: string,
    op: Op,
  ): Promise<BotStorageResult<Op['kind']>>
  mexericaStoragePlace<Op extends StoragePlaceOp>(
    teamId: string,
    op: Op,
  ): Promise<StoragePlaceResult<Op['kind']>>
  mexericaBotDeletion<Op extends BotDeletionOp>(
    teamId: string,
    op: Op,
  ): Promise<BotDeletionResult<Op['kind']>>
  mexericaBotStorageDownload(
    teamId: string | undefined,
    sessionId: string,
    fileId: string,
    name: string,
  ): Promise<boolean>
  /** Picks a file on this computer and sends it into \`folder\`; null when the picker was closed. */
  mexericaBotStorageUpload(
    teamId: string | undefined,
    sessionId: string,
    folder: string,
  ): Promise<string | null>
  /** A link of a few minutes that shows one version of a Bot's page in a browser. */
  mexericaBotPageLink(
    teamId: string | undefined,
    sessionId: string,
    artifactId: string,
    version: number,
    fileId?: string,
  ): Promise<string>
  /** The person's saved Drive pages and publications. */
  mexericaPages<Op extends PagesOp>(op: Op): Promise<PagesResult<Op['kind']>>
  /** A media's bytes to show it in the app; null when it is too large and only downloads. */
  mexericaBotStorageBytes(
    teamId: string | undefined,
    sessionId: string,
    fileId: string,
  ): Promise<Uint8Array | null>
}
