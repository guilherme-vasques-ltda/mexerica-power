import { ipcRenderer, webUtils } from 'electron'

import type { StageAttachmentRequest } from '../main/mexerica/engine/responses-attachment-host.ts'
import type { responsesAttachmentChannels } from './responses-attachment-channels.ts'

let selected = Promise.resolve()

type Channels = typeof responsesAttachmentChannels
const invoke = <K extends keyof Channels>(
  name: K,
  ...args: Parameters<Channels[K]> extends [unknown, ...infer Args] ? Args : never
) => ipcRenderer.invoke(name, ...args) as ReturnType<Channels[K]>

export const responsesAttachmentApi = {
  getPathForFile(file: File) {
    const path = webUtils.getPathForFile(file)

    if (path) {
      const remember = invoke('mexerica:rememberResponsesAttachmentPick', path)

      selected = Promise.allSettled([selected, remember]).then(() => undefined)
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
  mexericaInspectResponsesAttachments: async (paths: string[]) => {
    await selected

    return invoke('mexerica:inspectResponsesAttachments', paths)
  },
  mexericaPrepareResponsesAttachments: (request: StageAttachmentRequest & { instanceId: string }) =>
    invoke('mexerica:prepareResponsesAttachments', request),
}
