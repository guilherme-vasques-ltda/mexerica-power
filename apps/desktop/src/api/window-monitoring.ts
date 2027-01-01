// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CopyTransferResult, CopyTransferSource } from '../../shared/mexerica/copy-transfer.ts'
import type {
  UptimeKumaInstance,
  UptimeKumaMonitor,
} from '../../shared/types/infra-integrations.ts'
import type { BindingShare } from '../lib/bindingShare.ts'
import type { FileTransferGroup, MonitoringOverview } from '../types/app-misc.ts'

export type WindowMonitoringApi = {
  fileTransferCopyOne?: (source: CopyTransferSource) => Promise<CopyTransferResult>
  atlasBindUptimeKumaInstance(
    teamId: string,
    input: {
      label: string
      baseUrl: string
      username?: string | null
      password?: string | null
      authToken?: string | null
    },
    share?: BindingShare,
  ): Promise<UptimeKumaInstance>
  atlasUnbindUptimeKumaInstance(teamId: string, instanceId: string): Promise<void>
  atlasListUptimeKumaMonitors(teamId: string, instanceId: string): Promise<UptimeKumaMonitor[]>
  atlasGetMonitoringOverview(teamId: string): Promise<MonitoringOverview>
  fileTransferUpload(args: {
    teamId: string
    sessionId?: string
    filePaths: string[]
  }): Promise<FileTransferGroup>
  fileTransferResolve(args: {
    teamId: string
    sessionId?: string
    groupId: string
    channelId?: string
  }): Promise<FileTransferGroup>
  fileTransferReadText(args: {
    teamId: string
    sessionId?: string
    groupId: string
    fileId: string
    channelId?: string
  }): Promise<{ text: string; fileName: string } | { tooLarge: true; fileName: string }>
  fileTransferListDownloads(args: {
    teamId: string
    sessionId?: string
  }): Promise<{ groups: FileTransferGroup[] }>
  /** A file's bytes for an in-app preview; null over the cap, expired, missing or empty. */
  fileTransferReadOne(args: {
    channelId?: string
    teamId: string
    sessionId?: string
    groupId: string
    fileId: string
    maxBytes: number
  }): Promise<Uint8Array<ArrayBuffer> | null>
  fileTransferRevealInFolder(path: string): Promise<void>
  readImageAttachment(
    path: string,
  ): Promise<{ mediaType: string; url: string; fileName: string } | null>
  readOriginalImageAttachment(
    path: string,
  ): Promise<{ bytes: Uint8Array; mimeType: string; fileName: string } | null>
  attachmentDirectoryPaths(paths: string[]): Promise<string[]>
  fileTransferDownloadOne(args: {
    teamId: string
    sessionId?: string
    groupId: string
    fileId: string
    fileName: string
    channelId?: string
  }): Promise<{ saved: boolean; path?: string }>
  fileTransferDownloadAllZip(args: {
    teamId: string
    sessionId?: string
    groupId: string
    zipName: string
    channelId?: string
  }): Promise<{ saved: boolean; path?: string; count?: number; skipped?: number }>
  atlasDeleteBetterStackMonitor(
    teamId: string,
    integrationId: string,
    monitorId: string,
  ): Promise<void>
  atlasDeleteBetterStackHeartbeat(
    teamId: string,
    integrationId: string,
    heartbeatId: string,
  ): Promise<void>
}
