import { ipcRenderer } from 'electron'

import {
  FRAMES_RESTARTED_CHANNEL,
  PREVIEW_WATCH_CHANNEL,
} from '../../shared/mexerica/preview-watch.ts'

import type { PreviewWatchApi } from '../../shared/mexerica/preview-watch.ts'

export const previewWatchApi: PreviewWatchApi = {
  mexericaPreviewStuck: (frameName) => ipcRenderer.invoke(PREVIEW_WATCH_CHANNEL, frameName),
  onMexericaFramesRestarted: (cb) => {
    const listener = () => cb()

    ipcRenderer.on(FRAMES_RESTARTED_CHANNEL, listener)

    return () => ipcRenderer.removeListener(FRAMES_RESTARTED_CHANNEL, listener)
  },
}
