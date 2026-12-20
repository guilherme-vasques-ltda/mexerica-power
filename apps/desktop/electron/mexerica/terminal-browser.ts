// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A local terminal's $BROWSER helper: gives the shell a POSIX script whose URLs
// are opened in the conversation's browser instead of the host default browser.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { startTerminalBrowserServer } from './terminal-browser-server.ts'

import type { TerminalBrowserServer } from './terminal-browser-server.ts'
import type { App } from 'electron'

export { terminalBrowserUrl } from '../../shared/mexerica/terminal-links.ts'
export { startTerminalBrowserServer } from './terminal-browser-server.ts'
export type { TerminalBrowserServer } from './terminal-browser-server.ts'

export type TerminalBrowserEnvOptions = {
  enabled: boolean
  platform: NodeJS.Platform
  helperPath?: string
  token: string
}

/** Extra env for a local shell; an existing BROWSER (even empty) is always kept. */
export function terminalBrowserEnv(
  baseEnv: Record<string, string | undefined>,
  options: TerminalBrowserEnvOptions,
): Record<string, string> {
  if ('BROWSER' in baseEnv) return {}
  if (!options.enabled || options.platform === 'win32') return {}
  const helperPath = options.helperPath

  if (!helperPath || /[\s:]/.test(helperPath)) return {}

  return { BROWSER: helperPath, MEXERICA_TERMINAL_BROWSER_TOKEN: options.token }
}

const require = createRequire(import.meta.url)

/** The Electron app, loaded lazily so a plain Node test can import this module. */
function currentApp(): App | undefined {
  try {
    return (require('electron') as { app?: App }).app
  } catch {
    return undefined
  }
}

const linksFile = () => {
  const base = currentApp()?.getPath('userData')

  return base ? path.join(base, 'terminal-links.json') : null
}

export function readTerminalLinksEnabled(): boolean {
  const file = linksFile()

  if (!file) return true
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as { enabled?: unknown }

    return typeof value.enabled === 'boolean' ? value.enabled : true
  } catch {
    return true
  }
}

export function writeTerminalLinksEnabled(enabled: boolean): void {
  const file = linksFile()

  if (!file) throw new Error('The app data folder is unavailable.')
  writeFileSync(file, JSON.stringify({ enabled }), { mode: 0o600 })
}

const warnUnavailable = (error: unknown) =>
  console.warn(
    `Terminal browser helper unavailable: ${error instanceof Error ? error.message : String(error)}`,
  )

let server: TerminalBrowserServer | undefined

function ensureServer(): TerminalBrowserServer {
  if (!server) {
    const next = startTerminalBrowserServer()

    next.ready.catch((error: unknown) => {
      warnUnavailable(error)
      next.close()
      if (server === next) server = undefined
    })
    server = next
  }

  return server
}

type BrowserRegistration = { env: Record<string, string>; dispose: () => void }

/** Hands the shell a helper that routes its $BROWSER calls to `onOpen`; a no-op when off. */
export function registerTerminalBrowser(onOpen: (url: string) => boolean): BrowserRegistration {
  if (!currentApp()) return { env: {}, dispose: () => undefined }
  const enabled = readTerminalLinksEnabled()

  if (!enabled || process.platform === 'win32' || 'BROWSER' in process.env)
    return { env: {}, dispose: () => undefined }

  try {
    const active = ensureServer()
    const token = active.register(onOpen)
    const env = terminalBrowserEnv(process.env, {
      enabled,
      platform: process.platform,
      helperPath: active.helperPath,
      token,
    })

    if (Object.keys(env).length === 0) {
      active.unregister(token)

      return { env: {}, dispose: () => undefined }
    }

    return {
      env,
      dispose: () => active.unregister(token),
    }
  } catch (error) {
    warnUnavailable(error)

    return { env: {}, dispose: () => undefined }
  }
}

export function stopTerminalBrowser(): void {
  server?.close()
  server = undefined
}
