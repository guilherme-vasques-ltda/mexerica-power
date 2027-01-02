import { ipcRenderer } from 'electron'

import type {
  BotInitiativeRequest,
  BotInitiativeWindowApi,
} from '../../shared/mexerica/bot-initiative.ts'

export const botInitiativePreloadApi: BotInitiativeWindowApi = {
  mexericaBotInitiative: (request: BotInitiativeRequest) =>
    ipcRenderer.invoke('mexerica:botInitiative', request),
}
