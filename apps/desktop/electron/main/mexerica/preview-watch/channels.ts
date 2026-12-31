import { webContents } from 'electron'

import {
  FRAMES_RESTARTED_CHANNEL,
  PREVIEW_WATCH_CHANNEL,
} from '../../../../shared/mexerica/preview-watch.ts'
import { FILE_PREVIEW_FRAME_NAME } from '../../file-preview-guard.ts'
import { owner } from '../../local-ipc-owner.ts'

import { previewWatch } from './watch.ts'

import type { Frame, Page } from './watch.ts'
import type { IpcMainInvokeEvent, WebContents, WebFrameMain } from 'electron'

/** Read at once: a frame that left the page refuses every question about it. */
function framesOf(contents: WebContents): WebFrameMain[] {
  if (contents.isDestroyed()) return []

  return contents.mainFrame.framesInSubtree.filter((frame) => !frame.isDestroyed())
}

function pageOf(contents: WebContents): Page {
  return {
    frames: (): Frame[] =>
      framesOf(contents).map((frame) => ({
        name: frame.name,
        osProcessId: frame.osProcessId,
        executeJavaScript: (code) => frame.executeJavaScript(code),
      })),
    restarted: () => {
      if (!contents.isDestroyed()) contents.send(FRAMES_RESTARTED_CHANNEL)
    },
  }
}

/** Never the process of a page itself, only one that holds nothing but frames. */
function closeProcess(pid: number): boolean {
  const pages = webContents.getAllWebContents().filter((contents) => !contents.isDestroyed())

  if (pid <= 0 || pages.some((contents) => contents.getOSProcessId() === pid)) return false
  try {
    return process.kill(pid, 'SIGKILL')
  } catch {
    return false
  }
}

const watch = previewWatch({
  closeProcess,
  pages: () => webContents.getAllWebContents().map(pageOf),
})

export const previewWatchChannels = {
  [PREVIEW_WATCH_CHANNEL]: async (event: IpcMainInvokeEvent, name: unknown) => {
    const contents = owner(event)

    if (typeof name !== 'string' || !name.startsWith(FILE_PREVIEW_FRAME_NAME)) return false

    return watch(pageOf(contents), name)
  },
}
