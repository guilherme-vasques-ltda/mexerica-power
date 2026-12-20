import { ipcRenderer } from 'electron'

import type { SupportEdits } from '../../shared/mexerica/support.ts'

/** The report card's and Management's report calls (MEP-991). */
export const supportPreloadApi = {
  mexericaSupportCapabilities: () => ipcRenderer.invoke('mexerica:supportCapabilities'),
  mexericaSupportFacts: () => ipcRenderer.invoke('mexerica:supportFacts'),
  mexericaSupportReport: (id: string) => ipcRenderer.invoke('mexerica:supportReport', id),
  mexericaSupportDecide: (
    id: string,
    decision: 'send' | 'dismiss',
    images?: string[],
    edits?: SupportEdits,
  ) => ipcRenderer.invoke('mexerica:supportDecide', id, decision, images, edits),
  mexericaAdminTicketStatus: (id: string, status: string, fixedIn?: string) =>
    ipcRenderer.invoke('mexerica:adminTicketStatus', id, status, fixedIn),
  mexericaAdminTicketImage: (id: string, index: number) =>
    ipcRenderer.invoke('mexerica:adminTicketImage', id, index),
  mexericaAdminXBotConnect: () => ipcRenderer.invoke('mexerica:adminXBotConnect'),
}
