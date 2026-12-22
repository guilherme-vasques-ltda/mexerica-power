// The frozen picture of one screen that the person frames an area of. It lives in memory only.
import { isRegion } from '../../../../shared/mexerica/show-on-screen.ts'
import { isProtectedWindowName } from '../screen-guard/protected.ts'

import type { Region, RegionFailure } from '../../../../shared/mexerica/show-on-screen.ts'
import type { DesktopCapturerSource, Display, NativeImage, SourcesOptions } from 'electron'

export type FrozenScreen =
  { ok: true; image: NativeImage; display: Display } | { ok: false; reason: RegionFailure }

export type FreezeEnv = {
  platform: NodeJS.Platform
  sessionType: string | undefined
  /** The Vault's setup window is open: nothing may look at the screen. */
  held: () => boolean
  permissionBlocked: () => Promise<boolean>
  /** The app in front is protected; only the macOS build can tell. */
  frontProtected: () => boolean
  protectedNames: () => readonly string[]
  ownSourceIds: () => readonly string[]
  displays: () => readonly Display[]
  display: () => Display
  getSources: (options: SourcesOptions) => Promise<DesktopCapturerSource[]>
}

/** The source that paints `display`; an id the system leaves out is matched by order. */
export function screenSource<T extends { display_id: string }>(
  sources: readonly T[],
  displays: readonly { id: number }[],
  display: { id: number },
): T | undefined {
  const exact = sources.find((source) => source.display_id === String(display.id))

  if (exact) return exact
  if (sources.length !== displays.length || sources.some((source) => source.display_id !== ''))
    return undefined

  return sources[displays.findIndex((item) => item.id === display.id)]
}

export async function freezeScreen(env: FreezeEnv): Promise<FrozenScreen> {
  // Wayland hands the screen over only through its own picker, and hides the open windows.
  if (env.platform === 'linux' && env.sessionType === 'wayland')
    return { ok: false, reason: 'unsupported' }
  try {
    if (await env.permissionBlocked()) return { ok: false, reason: 'permission' }
    const guarded = async () => {
      if (env.held() || env.frontProtected()) return true
      const own = new Set(env.ownSourceIds())
      const names = env.protectedNames()
      const windows = await env.getSources({
        types: ['window'],
        thumbnailSize: { width: 0, height: 0 },
      })

      return windows.some(({ id, name }) => !own.has(id) && isProtectedWindowName(name, names))
    }

    if (await guarded()) return { ok: false, reason: 'protected' }
    const display = env.display()
    const sources = await env.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
      },
    })
    const source = screenSource(sources, env.displays(), display)

    // A window that opened while the screen was read is in the picture too.
    if (await guarded()) return { ok: false, reason: 'protected' }
    if (!source || source.thumbnail.isEmpty()) return { ok: false, reason: 'failed' }

    return { ok: true, image: source.thumbnail, display }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

/** The framed area in the picture's own pixels, kept inside it. */
export function cropRect(region: Region, size: { width: number; height: number }) {
  const x = Math.min(size.width - 1, Math.floor(region.x * size.width))
  const y = Math.min(size.height - 1, Math.floor(region.y * size.height))

  return {
    x,
    y,
    width: Math.max(1, Math.min(size.width - x, Math.round(region.width * size.width))),
    height: Math.max(1, Math.min(size.height - y, Math.round(region.height * size.height))),
  }
}

export function cropScreen(
  image: Pick<NativeImage, 'crop' | 'getSize'>,
  region: unknown,
): Uint8Array | null {
  if (!isRegion(region)) return null
  const bytes = image.crop(cropRect(region, image.getSize())).toPNG()

  return bytes.length > 0 ? new Uint8Array(bytes) : null
}
