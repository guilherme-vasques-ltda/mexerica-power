import { ipcRenderer } from 'electron'

import type { ImageOp } from './images.ts'

/** Images from a text (MEP-1599), asked of main, which holds the sign-in. */
export const imagesPreloadApi = {
  mexericaImages: (op: ImageOp) => ipcRenderer.invoke('mexerica:images', op),
}
