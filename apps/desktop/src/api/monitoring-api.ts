import type { BindingShare } from '../lib/bindingShare.ts'

export const monitoringApi = {
  atlasBindUptimeKumaInstance: (
    teamId: string,
    input: {
      label: string
      baseUrl: string
      username?: string | null
      password?: string | null
      authToken?: string | null
    },
    share?: BindingShare,
  ) => window.api.atlasBindUptimeKumaInstance(teamId, input, share),
  atlasUnbindUptimeKumaInstance: (teamId: string, instanceId: string) =>
    window.api.atlasUnbindUptimeKumaInstance(teamId, instanceId),
  atlasListUptimeKumaMonitors: (teamId: string, instanceId: string) =>
    window.api.atlasListUptimeKumaMonitors(teamId, instanceId),
  atlasGetMonitoringOverview: (teamId: string) => window.api.atlasGetMonitoringOverview(teamId),
  fileTransferUpload: (args: { teamId: string; sessionId?: string; filePaths: string[] }) =>
    window.api.fileTransferUpload(args),
  fileTransferResolve: (args: {
    teamId: string
    sessionId?: string
    groupId: string
    channelId?: string
    imagePreviews?: 'first' | 'all'
  }) => window.api.fileTransferResolve(args),
  fileTransferReadText: (args: {
    teamId: string
    sessionId?: string
    groupId: string
    fileId: string
    channelId?: string
  }) => window.api.fileTransferReadText(args),
  fileTransferListDownloads: (args: { teamId: string; sessionId?: string }) =>
    window.api.fileTransferListDownloads(args),
  fileTransferReadOne: (args: {
    channelId?: string
    teamId: string
    sessionId?: string
    groupId: string
    fileId: string
    maxBytes: number
  }) => window.api.fileTransferReadOne(args),
  fileTransferRevealInFolder: (path: string) => window.api.fileTransferRevealInFolder(path),
  readImageAttachment: (path: string) => window.api.readImageAttachment(path),
  readOriginalImageAttachment: (path: string) => window.api.readOriginalImageAttachment(path),
  attachmentDirectoryPaths: (paths: string[]) => window.api.attachmentDirectoryPaths(paths),
  fileTransferDownloadOne: (args: {
    teamId: string
    sessionId?: string
    groupId: string
    fileId: string
    fileName: string
    channelId?: string
  }) => window.api.fileTransferDownloadOne(args),
  fileTransferDownloadAllZip: (args: {
    teamId: string
    sessionId?: string
    groupId: string
    zipName: string
    channelId?: string
  }) => window.api.fileTransferDownloadAllZip(args),
  atlasDeleteBetterStackMonitor: (teamId: string, integrationId: string, monitorId: string) =>
    window.api.atlasDeleteBetterStackMonitor(teamId, integrationId, monitorId),
  atlasDeleteBetterStackHeartbeat: (teamId: string, integrationId: string, heartbeatId: string) =>
    window.api.atlasDeleteBetterStackHeartbeat(teamId, integrationId, heartbeatId),
}
