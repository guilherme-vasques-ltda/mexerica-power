import { ipcRenderer } from 'electron'

/** The report card's and Management's report calls (MEP-991). */
export const supportPreloadApi = {
  mexericaSupportCapabilities: () => ipcRenderer.invoke('mexerica:supportCapabilities'),
  mexericaSupportFacts: () => ipcRenderer.invoke('mexerica:supportFacts'),
  mexericaSupportReport: (id: string) => ipcRenderer.invoke('mexerica:supportReport', id),
  mexericaSupportDecide: (id: string, decision: 'send' | 'dismiss') =>
    ipcRenderer.invoke('mexerica:supportDecide', id, decision),
  mexericaAdminTicketStatus: (id: string, status: string) =>
    ipcRenderer.invoke('mexerica:adminTicketStatus', id, status),
}
