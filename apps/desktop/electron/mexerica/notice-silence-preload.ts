import { ipcRenderer } from 'electron'

import type { NoticeSilenceWindowApi } from '../../shared/mexerica/notice-silence.ts'

export const noticeSilencePreloadApi: NoticeSilenceWindowApi = {
  mexericaNoticeSilence: (request) => ipcRenderer.invoke('mexerica:noticeSilence', request),
}
