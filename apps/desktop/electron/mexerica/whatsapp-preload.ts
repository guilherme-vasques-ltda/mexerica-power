import { ipcRenderer } from 'electron'

import type { BotTools } from '../../src/mexerica/bot-tools/client'
import type { WhatsappOp } from '../../src/mexerica/whatsapp/client'

/** The WhatsApp pairing and Bot tools calls of the window API. */
export function whatsappPreloadApi() {
  return {
    mexericaWhatsappCapabilities: () => ipcRenderer.invoke('mexerica:whatsappCapabilities'),
    mexericaWhatsapp: (teamId: string, botId: string, op: WhatsappOp) =>
      ipcRenderer.invoke('mexerica:whatsapp', teamId, botId, op),
    mexericaWhatsappPairStart: (teamId: string, botId: string) =>
      ipcRenderer.invoke('mexerica:whatsappPairStart', teamId, botId),
    mexericaWhatsappPairStop: (botId: string) =>
      ipcRenderer.invoke('mexerica:whatsappPairStop', botId),
    mexericaBotToolsOffer: () => ipcRenderer.invoke('mexerica:botToolsOffer'),
    mexericaBotTools: (botId: string) => ipcRenderer.invoke('mexerica:botTools', botId),
    mexericaSaveBotTools: (botId: string, tools: BotTools) =>
      ipcRenderer.invoke('mexerica:saveBotTools', botId, tools),
    mexericaPlanStatusRules: (teamId: string, botId: string) =>
      ipcRenderer.invoke('mexerica:planStatusRules', teamId, botId),
    mexericaRevokePlanStatus: (teamId: string, botId: string, id: string) =>
      ipcRenderer.invoke('mexerica:revokePlanStatus', teamId, botId, id),
    mexericaBotPacksRequest: (method: string, path: string, body?: unknown) =>
      ipcRenderer.invoke('mexerica:botPacksRequest', method, path, body),
    onMexericaWhatsappPairing: (cb: (message: unknown) => void) => {
      const handler = (_e: unknown, message: unknown) => cb(message)

      ipcRenderer.on('mexerica:whatsappPairing', handler)

      return () => {
        ipcRenderer.removeListener('mexerica:whatsappPairing', handler)
      }
    },
  }
}
