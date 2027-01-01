import { resolveSkybergaPreloadApi } from './preload-adapter.ts'

import type { createSkybergaPreloadApi } from '../../../electron/preload-parts/skyberga.ts'

type Desktop = NonNullable<ReturnType<typeof createSkybergaPreloadApi>>

// Main passes the preload switch only after the feature and the local driver are ready.
export function desktopBridge(source: unknown = globalThis.window) {
  const api = resolveSkybergaPreloadApi(source)

  if (!api) return null
  const raw = (source as { mexericaSkyberga: Partial<Desktop> }).mexericaSkyberga
  const host = raw.host

  if (
    !host ||
    typeof host.context !== 'function' ||
    typeof host.availability !== 'function' ||
    typeof host.request !== 'function' ||
    typeof host.onRequest !== 'function' ||
    typeof host.voice !== 'function' ||
    typeof host.onVoice !== 'function' ||
    typeof raw.resizeContent !== 'function'
  )
    return null

  return {
    api,
    host,
    resizeContent: (size: { width: number; height: number }) => {
      void raw.resizeContent?.(size).catch(() => undefined)
    },
  }
}
export const SKYBERGA_SECTION = 'device.skyberga'
export type DesktopBridge = NonNullable<ReturnType<typeof desktopBridge>>
export type PanelReply = NonNullable<Parameters<Parameters<DesktopBridge['host']['onReply']>[0]>[0]>
export type Availability = Awaited<ReturnType<DesktopBridge['host']['availability']>>

let destination: 'jev' | 'protectedApps' | 'live' | 'quick' | 'saved' | undefined

export function settingsDestination(part?: 'jev' | 'protectedApps' | 'live' | 'quick' | 'saved') {
  const previous = destination

  destination = part

  return previous
}
