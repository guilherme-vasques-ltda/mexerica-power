// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, desktopCapturer, screen } from 'electron'

import { eligibleSources, PROTECTED_WINDOW_NAMES } from './sources.ts'

import type { ListedWindow } from './sources.ts'

export type CaptureFailure = 'permission' | 'stale' | 'empty' | 'failed'

export type CaptureResult =
  { ok: true; bytes: Uint8Array; name: string } | { ok: false; reason: CaptureFailure }

type CaptureEnv = {
  getSources: (options: Electron.SourcesOptions) => Promise<Electron.DesktopCapturerSource[]>
  ownSourceIds: () => string[]
  largestDisplay: () => { width: number; height: number }
  protectedNames: readonly string[]
}

const MAX_EDGE = 8192

const defaultEnv: CaptureEnv = {
  protectedNames: PROTECTED_WINDOW_NAMES,
  getSources: (options) => desktopCapturer.getSources(options),
  ownSourceIds: () =>
    BrowserWindow.getAllWindows()
      .filter((win) => !win.isDestroyed())
      .map((win) => win.getMediaSourceId()),
  largestDisplay: () => {
    const displays = screen.getAllDisplays()

    if (displays.length === 0) return { width: 1920, height: 1080 }
    let best = { width: 0, height: 0 }

    for (const display of displays) {
      const width = Math.round(display.size.width * display.scaleFactor)
      const height = Math.round(display.size.height * display.scaleFactor)

      if (width * height > best.width * best.height) best = { width, height }
    }
    const longest = Math.max(best.width, best.height, 1)
    const scale = longest > MAX_EDGE ? MAX_EDGE / longest : 1

    return {
      width: Math.max(1, Math.floor(best.width * scale)),
      height: Math.max(1, Math.floor(best.height * scale)),
    }
  },
}

export async function captureSource(
  id: unknown,
  env: Partial<CaptureEnv> = {},
): Promise<CaptureResult> {
  if (typeof id !== 'string' || !id) return { ok: false, reason: 'stale' }
  const deps = { ...defaultEnv }

  for (const key of Object.keys(env) as (keyof CaptureEnv)[])
    if (env[key] !== undefined) (deps as Record<string, unknown>)[key] = env[key]

  try {
    const listed = eligibleSources(
      await deps.getSources({
        types: ['window'],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true,
      }),
      { ownSourceIds: deps.ownSourceIds(), protectedNames: deps.protectedNames },
    )

    if (!listed.some((source) => source.id === id)) return { ok: false, reason: 'stale' }
    const size = deps.largestDisplay()
    const fresh = eligibleSources(
      await deps.getSources({
        types: ['window'],
        thumbnailSize: size,
        fetchWindowIcons: false,
      }),
      { ownSourceIds: deps.ownSourceIds(), protectedNames: deps.protectedNames },
    )
    const target = fresh.find((source) => source.id === id)

    if (!target) return { ok: false, reason: 'stale' }
    if (target.thumbnail.isEmpty()) return { ok: false, reason: 'empty' }
    const bytes = target.thumbnail.toPNG()

    if (bytes.length === 0) return { ok: false, reason: 'empty' }

    return { ok: true, bytes, name: target.name }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

export type WindowCaptureListItem = ListedWindow
