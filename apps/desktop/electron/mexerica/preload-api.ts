import { ipcRenderer } from 'electron'

import type { ChatConnectAnswer } from '../../src/mexerica/chat-connect/contract'
import type { CatalogProject } from '../../src/mexerica/composio/contract'
import type { BotStorageOp } from '../../src/mexerica/files/contract'
import type {
  ConnectionNameTarget,
  ConnectionRenameChange,
} from '../../src/mexerica/connection-names'

type Subscribe = (channel: string, cb: (payload: unknown) => void) => () => void

/** The bridge calls Mexerica adds to the Desktop window API (see src/mexerica/window-api.ts). */
export function mexericaPreloadApi(subscribeDeepLink: Subscribe) {
  return {
    atlasCatalogCapabilities: () => ipcRenderer.invoke('atlas:catalogCapabilities'),
    atlasCatalogServices: (query: { q?: string; cursor?: string }) =>
      ipcRenderer.invoke('atlas:catalogServices', query),
    atlasCatalogConnections: (teamId: string) =>
      ipcRenderer.invoke('atlas:catalogConnections', teamId),
    atlasStartCatalogConnection: (teamId: string, toolkit: string, again?: string) =>
      ipcRenderer.invoke('atlas:startCatalogConnection', teamId, toolkit, again),
    atlasConnectCatalogInWindow: (teamId: string, toolkit: string) =>
      ipcRenderer.invoke('atlas:connectCatalogInWindow', teamId, toolkit),
    atlasChatConnectAnswer: (teamId: string, answer: ChatConnectAnswer) =>
      ipcRenderer.invoke('atlas:chatConnectAnswer', teamId, answer),
    atlasBindCatalogProject: (teamId: string, id: string, project: CatalogProject) =>
      ipcRenderer.invoke('atlas:bindCatalogProject', teamId, id, project),
    atlasCatalogConnectionAsNew: (state: string) =>
      ipcRenderer.invoke('atlas:catalogConnectionAsNew', state),
    atlasWaitingCatalogConnections: (teamId: string) =>
      ipcRenderer.invoke('atlas:waitingCatalogConnections', teamId),
    atlasForgetCatalogConnection: (state: string) =>
      ipcRenderer.invoke('atlas:forgetCatalogConnection', state),
    atlasRemoveCatalogConnection: (teamId: string, id: string) =>
      ipcRenderer.invoke('atlas:removeCatalogConnection', teamId, id),
    onCatalogConnectionDeepLink: (cb: (payload: unknown) => void) =>
      subscribeDeepLink('deep-link:catalog-connection', cb),
    atlasConnectionNames: (target: ConnectionNameTarget) =>
      ipcRenderer.invoke('atlas:connectionNames', target),
    atlasRenameConnection: (target: ConnectionNameTarget, change: ConnectionRenameChange) =>
      ipcRenderer.invoke('atlas:renameConnection', target, change),
    mexericaVoiceCapabilities: () => ipcRenderer.invoke('mexerica:voiceCapabilities'),
    mexericaVoiceKeys: () => ipcRenderer.invoke('mexerica:voiceKeys'),
    mexericaSaveVoiceKey: (provider: string, key: string) =>
      ipcRenderer.invoke('mexerica:saveVoiceKey', provider, key),
    mexericaTestVoiceKey: (provider: string) =>
      ipcRenderer.invoke('mexerica:testVoiceKey', provider),
    mexericaRemoveVoiceKey: (provider: string) =>
      ipcRenderer.invoke('mexerica:removeVoiceKey', provider),
    mexericaSpeak: (requestId: string, provider: string, text: string) =>
      ipcRenderer.invoke('mexerica:speak', requestId, provider, text),
    mexericaStopSpeaking: (requestId: string) =>
      ipcRenderer.invoke('mexerica:stopSpeaking', requestId),
    mexericaReadingStarted: () => ipcRenderer.invoke('mexerica:readingStarted'),
    onMexericaStopReading: (cb: () => void) => {
      const handler = () => cb()

      ipcRenderer.on('mexerica:stopReading', handler)

      return () => {
        ipcRenderer.removeListener('mexerica:stopReading', handler)
      }
    },
    mexericaStorageCapabilities: () => ipcRenderer.invoke('mexerica:storageCapabilities'),
    mexericaStorageQuota: () => ipcRenderer.invoke('mexerica:storageQuota'),
    mexericaBotStorage: (teamId: string | undefined, sessionId: string, op: BotStorageOp) =>
      ipcRenderer.invoke('mexerica:botStorage', teamId, sessionId, op),
    mexericaBotStorageDownload: (...args: [string | undefined, string, string, string]) =>
      ipcRenderer.invoke('mexerica:botStorageDownload', ...args),
    mexericaQueueCapabilities: () => ipcRenderer.invoke('agent:mexericaQueueCapabilities'),
    mexericaReorderQueue: (sessionId: string, ids: string[], teamId?: string) =>
      ipcRenderer.invoke('agent:mexericaReorderQueue', sessionId, ids, teamId),
    mexericaReactionCapabilities: () => ipcRenderer.invoke('agent:mexericaReactionCapabilities'),
    mexericaBotReactions: () => ipcRenderer.invoke('agent:mexericaBotReactions'),
    mexericaSetBotReactions: (on: boolean) =>
      ipcRenderer.invoke('agent:mexericaSetBotReactions', on),
  }
}
