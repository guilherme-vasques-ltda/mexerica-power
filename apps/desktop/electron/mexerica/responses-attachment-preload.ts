import { ipcRenderer, webUtils } from 'electron'

import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type { responsesAttachmentChannels } from './responses-attachment-channels.ts'
import type { selectedVideoHistoryChannels } from './video-attachments/history.ts'

let selected = Promise.resolve()

type Channels = typeof responsesAttachmentChannels & typeof selectedVideoHistoryChannels
const invoke = <K extends keyof Channels>(
  name: K,
  ...args: Parameters<Channels[K]> extends [unknown, ...infer Args] ? Args : never
) => ipcRenderer.invoke(name, ...args) as ReturnType<Channels[K]>

export const responsesAttachmentApi = {
  mexericaListLocalVideos: (scope: Parameters<Channels['mexerica:listLocalVideos']>[1]) =>
    invoke('mexerica:listLocalVideos', scope),
  mexericaLocalVideoAction: (
    ...args: Parameters<Channels['mexerica:localVideoAction']> extends [unknown, ...infer Args]
      ? Args
      : never
  ) => invoke('mexerica:localVideoAction', ...args),
  getPathForFile(file: File) {
    const path = webUtils.getPathForFile(file)

    if (path) {
      const remember = invoke('mexerica:rememberResponsesAttachmentPick', path)

      selected = Promise.allSettled([selected, remember]).then(() => {})
    }

    return path
  },
  mexericaResponsesAttachmentsCapability: (
    instanceId: string,
    model: string,
    scope?: { teamId: string; chatId: string },
  ) =>
    scope
      ? invoke('mexerica:responsesAttachmentCapability', instanceId, model, scope)
      : invoke('mexerica:responsesAttachmentCapability', instanceId, model),
  mexericaProveOriginalPdf: (input: Parameters<Channels['mexerica:proveOriginalPdf']>[1]) =>
    invoke('mexerica:proveOriginalPdf', input),
  mexericaVideoAttachmentCapability: (
    instanceId: string,
    model: string,
    scope: { teamId: string; chatId: string },
    botId?: string,
  ) => invoke('mexerica:videoAttachmentCapability', instanceId, model, scope, botId),
  mexericaPostChannelVideo: (post: Parameters<Channels['mexerica:postChannelVideo']>[1]) =>
    invoke('mexerica:postChannelVideo', post),
  mexericaInspectResponsesAttachments: async (paths: string[]) => {
    await selected

    return invoke('mexerica:inspectResponsesAttachments', paths)
  },
  mexericaPrepareResponsesAttachments: (request: StageAttachmentRequest & { instanceId: string }) =>
    invoke('mexerica:prepareResponsesAttachments', request),
}
