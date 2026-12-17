import { ipcRenderer } from 'electron'

import type { TicketStatus } from '../../src/mexerica/admin/contract'

/** The report card's and Management's report calls (MEP-991). */
export const supportPreloadApi = {
  mexericaSupportCapabilities: () => ipcRenderer.invoke('mexerica:supportCapabilities'),
  mexericaSupportFacts: () => ipcRenderer.invoke('mexerica:supportFacts'),
  mexericaSupportReport: (id: string) => ipcRenderer.invoke('mexerica:supportReport', id),
  mexericaSupportDecide: (id: string, decision: 'send' | 'dismiss') =>
    ipcRenderer.invoke('mexerica:supportDecide', id, decision),
  mexericaAdminTicketStatus: (id: string, status: TicketStatus) =>
    ipcRenderer.invoke('mexerica:adminTicketStatus', id, status),
}
