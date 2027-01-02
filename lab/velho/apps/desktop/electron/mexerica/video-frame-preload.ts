import { ipcRenderer } from 'electron'

import type { FrameArea } from '../../shared/mexerica/video-frame.ts'

export const videoFramePreloadApi = {
  mexericaCaptureVideoFrame: (area: FrameArea) =>
    ipcRenderer.invoke('mexerica:captureVideoFrame', area),
}
