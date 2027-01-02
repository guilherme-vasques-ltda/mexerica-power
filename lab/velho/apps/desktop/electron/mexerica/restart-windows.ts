import { BrowserWindow, webContents } from 'electron'

import { RESTART_IDLE_PROBE } from '../../shared/mexerica/restart-activity.ts'

import { noteRestartActivity } from './restart-activity.ts'

import type { WebContents } from 'electron'

const workspaces = new Set<WebContents>()
let lastInput = Date.now()

export function restartWindowIdle(idleSeconds: number) {
  return Date.now() - lastInput >= idleSeconds * 1000
}

export function trackRestartWindow(contents: WebContents) {
  const input = () => {
    lastInput = Date.now()
    noteRestartActivity()
  }

  workspaces.add(contents)
  input()
  contents.on('before-input-event', input)
  contents.on('before-mouse-event', input)
  contents.on('did-start-navigation', noteRestartActivity)
  contents.once('destroyed', () => {
    workspaces.delete(contents)
    noteRestartActivity()
  })
}

export function knownRestartWindows() {
  return (
    BrowserWindow.getAllWindows().every(
      (win) => !win.isVisible() || workspaces.has(win.webContents),
    ) &&
    webContents
      .getAllWebContents()
      .every((page) => !page.isCurrentlyAudible() && page.getType() !== 'webview')
  )
}

export async function windowsReadyForRestart() {
  if (!knownRestartWindows() || !workspaces.size) return false
  const results = await Promise.all(
    [...workspaces].map(async (page) => {
      if (page.isDestroyed() || page.isLoadingMainFrame()) return false
      let timer: ReturnType<typeof setTimeout> | undefined

      try {
        return await Promise.race([
          page
            .executeJavaScript(
              `!window.dispatchEvent(new Event(${JSON.stringify(RESTART_IDLE_PROBE)}, { cancelable: true }))`,
            )
            .then((answer: unknown) => answer === true),
          new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), 2000)
          }),
        ])
      } catch {
        return false
      } finally {
        clearTimeout(timer)
      }
    }),
  )

  return results.every(Boolean)
}
