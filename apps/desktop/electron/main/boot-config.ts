// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { BrowserWindow } from 'electron'

import { apiUrl } from '../api-endpoint'
import { authSession } from '../auth-session'
import { isDiagnosticsEnabled, isUsageDataEnabled } from '../crash-reporter'

export const BOOT_CONFIG_ARG_PREFIX = '--mexerica-boot='
export const BOOT_CONFIG_UPDATED_CHANNEL = 'app:bootConfigUpdated'

export type BootConfigSnapshot = {
  bootId: string
  rev: number
  apiUrl: string
  sendDiagnostics: boolean
  sendUsageData: boolean
}

const PROCESS_BOOT_ID = randomUUID()
let revision = 0
let subscribed = false

export function currentBootConfig(): BootConfigSnapshot {
  return {
    bootId: PROCESS_BOOT_ID,
    rev: revision,
    apiUrl: apiUrl(),
    sendDiagnostics: isDiagnosticsEnabled(),
    sendUsageData: isUsageDataEnabled(),
  }
}

export function bootConfigAdditionalArg(): string {
  return `${BOOT_CONFIG_ARG_PREFIX}${encodeURIComponent(JSON.stringify(currentBootConfig()))}`
}

export function broadcastBootConfig(): void {
  revision += 1
  const snapshot = currentBootConfig()

  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(BOOT_CONFIG_UPDATED_CHANNEL, snapshot)
  }
}

export function initBootConfigSync(): void {
  if (subscribed) return
  subscribed = true
  authSession.subscribe((next, prev) => {
    if (next.api !== prev.api) broadcastBootConfig()
  })
}
