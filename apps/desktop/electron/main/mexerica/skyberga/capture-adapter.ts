// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { isBounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { Bounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { sameSurface } from './safety-gate.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

export const FRAME_GRID = Object.freeze({ width: 256, height: 160 })
const gridBytes = FRAME_GRID.width * FRAME_GRID.height * 4
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function frameChanged(before: Uint8Array, after: Uint8Array, threshold = 0.015): boolean {
  if (
    before.length !== gridBytes ||
    after.length !== gridBytes ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    threshold > 1
  )
    return false
  let difference = 0

  for (let at = 0; at < gridBytes; at += 4) {
    difference +=
      Math.abs(before[at]! - after[at]!) +
      Math.abs(before[at + 1]! - after[at + 1]!) +
      Math.abs(before[at + 2]! - after[at + 2]!)
  }

  return difference / (FRAME_GRID.width * FRAME_GRID.height * 3 * 255) >= threshold
}

type Sample = SurfaceIdentity & { startTime: string; windowFrame?: Bounds }
type Options = {
  executable: string
  surface: () => Sample | null
  excludedWindows: () => readonly number[]
  protectedApps?: () => readonly string[]
  launch?: typeof spawn
}

const isStarted = ({ startTime }: Sample) => /^\d+:\d+$/.test(startTime)

export function createCaptureAdapter(options: Options) {
  if (!isAbsolute(options.executable)) throw new TypeError('Expected absolute capture helper path')

  return async (
    expected: SurfaceIdentity,
    bounds: Bounds,
    signal: AbortSignal,
    authorize: () => boolean,
  ): Promise<Uint8Array | null> => {
    const target = { ...expected }
    const allowed = () => {
      try {
        const surface = !signal.aborted && authorize() && options.surface()

        return surface && sameSurface(target, surface) && isStarted(surface) ? { ...surface } : null
      } catch {
        return null
      }
    }
    const before = allowed()

    if (!before || !isBounds(bounds)) return null
    const bytes = await takePicture(options, before, bounds, signal)

    if (!bytes || allowed()?.startTime === before.startTime) return bytes
    bytes.fill(0)

    return null
  }
}

/**
 * Live's picture of the window in front. It looks at the window again once the picture is ready, as
 * above, but the looks never hold the process, which also receives the Pause button (MEP-1926).
 */
export function createLiveCapture<T extends Sample & { windowFrame: Bounds }>(
  options: Omit<Options, 'surface'> & { look: () => Promise<T | null> },
) {
  if (!isAbsolute(options.executable)) throw new TypeError('Expected absolute capture helper path')

  /** `seen` is the window just looked at; `authorize` judges it, and then the one found after. */
  return async (
    seen: T,
    signal: AbortSignal,
    authorize: (surface: T) => boolean,
  ): Promise<Uint8Array | null> => {
    const before = { ...seen }
    const allowed = (surface: T | null) => {
      try {
        return (
          !signal.aborted &&
          surface !== null &&
          sameSurface(before, surface) &&
          before.startTime === surface.startTime &&
          isStarted(surface) &&
          authorize(surface)
        )
      } catch {
        return false
      }
    }

    if (!allowed(before) || !isBounds(before.windowFrame)) return null
    const bytes = await takePicture(options, before, before.windowFrame, signal)

    if (!bytes || allowed(await options.look().catch(() => null))) return bytes
    bytes.fill(0)

    return null
  }
}

/** Runs the capture helper once. The caller still has to check the window again before using it. */
function takePicture(
  options: Omit<Options, 'surface'>,
  target: Sample,
  bounds: Bounds,
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  const limit = 24 * 1024 * 1024
  const args = process.platform === 'win32' ? ['--capture'] : []
  const child = (options.launch ?? spawn)(options.executable, args, {
    stdio: ['pipe', 'pipe', 'ignore'],
  })

  return new Promise((resolve) => {
    const parts: Buffer[] = []
    let size = 0
    let failed = false
    const stop = () => {
      failed = true
      for (const part of parts.splice(0)) part.fill(0)
      child.kill('SIGKILL')
    }
    const timer = setTimeout(stop, 2500)

    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
    child.stdout?.on('data', (part: Buffer) => {
      size += part.length
      if (!failed && size <= limit) parts.push(part)
      else {
        part.fill(0)
        if (!failed) stop()
      }
    })
    child.stdin?.on('error', stop)
    child.once('error', stop)
    child.once('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      const bytes = code === 0 && !failed ? Buffer.concat(parts) : null

      for (const part of parts) part.fill(0)
      if (!bytes) return resolve(null)
      if (bytes.length > signature.length && bytes.subarray(0, signature.length).equals(signature))
        return resolve(bytes)
      bytes.fill(0)
      resolve(null)
    })
    if (!failed)
      child.stdin?.end(
        JSON.stringify({
          process: { pid: target.appPid, startTime: target.startTime },
          windowId: target.windowId,
          ...(process.platform === 'win32' && { windowFrame: target.windowFrame }),
          bounds,
          excludedWindows: options.excludedWindows(),
          excludedProcess: process.pid,
          protectedApps: options.protectedApps?.() ?? [],
          grid: false,
        }) + '\n',
      )
  })
}
