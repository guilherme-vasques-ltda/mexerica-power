// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Main-process adapter for local macOS Apple Vision window OCR (`skyberga-ocr`).
// Returns `quick_unsupported` on non-macOS platforms and validates every returned label strictly.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'

import { QUICK_LIMITS } from '../../../../../../packages/skyberga/src/quick.ts'

import { validateOcrLabels } from './label-match.ts'
import { sameSurface } from './safety-gate.ts'

import type { Bounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { OcrLabel } from './label-match.ts'
import type { QuickRunError } from './quick-runner.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

type Seen = (SurfaceIdentity & { startTime: string }) | null
type Options = {
  platform?: NodeJS.Platform
  executable: string
  surface: (signal: AbortSignal) => Seen | Promise<Seen>
  excludedWindows: () => readonly number[]
  protectedApps?: () => readonly string[]
  timeoutMs?: number
  launch?: typeof spawn
}

export type OcrAdapterResult =
  | { ok: true; observationId: string; labels: readonly OcrLabel[] }
  | { ok: false; error: QuickRunError }

const MAX_STDOUT_BYTES = 256 * 1024
/** The slower reading, for what the quick one got a letter wrong in. */
const ACCURATE_MS = 2500
/** Starting the helper and taking the picture, on top of the reading itself. */
const STARTUP_MS = 600

export function createOcrAdapter(options: Options) {
  const platform = options.platform ?? process.platform

  if (platform === 'darwin' && !isAbsolute(options.executable)) {
    throw new TypeError('Expected absolute OCR helper path')
  }

  return async (
    expected: SurfaceIdentity,
    signal: AbortSignal,
    authorize: () => boolean | Promise<boolean>,
    accurate = false,
    /** A part of the window to read finely along with the quick reading of all of it. */
    near?: Bounds,
  ): Promise<OcrAdapterResult> => {
    if (platform !== 'darwin') return { ok: false, error: 'quick_unsupported' }
    const target = { ...expected }
    const allowed = async () => {
      try {
        const live = !signal.aborted && (await authorize()) && (await options.surface(signal))

        return live &&
          !signal.aborted &&
          sameSurface(target, live) &&
          /^\d+:\d+$/.test(live.startTime)
          ? { ...live }
          : null
      } catch {
        return null
      }
    }
    const before = await allowed()

    if (!before) return { ok: false, error: 'quick_target_missing' }

    const timeoutMs =
      accurate || near
        ? ACCURATE_MS
        : Math.min(1000, Math.max(50, options.timeoutMs ?? QUICK_LIMITS.ocrTimeoutMs))
    const child = (options.launch ?? spawn)(options.executable, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    return new Promise((resolve) => {
      const stdoutParts: Buffer[] = []
      const stderrParts: Buffer[] = []
      let stdoutSize = 0
      let failed = false
      const stop = () => {
        failed = true
        child.kill('SIGKILL')
      }
      const timer = setTimeout(stop, timeoutMs + STARTUP_MS)

      signal.addEventListener('abort', stop, { once: true })
      if (signal.aborted) stop()
      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutSize += chunk.length
        if (!failed && stdoutSize <= MAX_STDOUT_BYTES) stdoutParts.push(chunk)
        else if (!failed) stop()
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderrParts.length < 4 && chunk.length <= 256) stderrParts.push(chunk)
      })
      child.stdin?.on('error', stop)
      child.once('error', stop)
      const finish = async (code: number | null) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', stop)
        const after = code === 0 && !failed && (await allowed())

        if (!after || before.startTime !== after.startTime) {
          const reason = Buffer.concat(stderrParts).toString('utf8').trim()

          if (reason === 'overlap' || reason === 'secureInput') {
            return resolve({ ok: false, error: 'quick_protected_app' })
          }

          return resolve({ ok: false, error: 'quick_unsupported' })
        }
        try {
          const parsed = JSON.parse(Buffer.concat(stdoutParts).toString('utf8')) as {
            ok?: unknown
            windowId?: unknown
            labels?: unknown
          }

          if (parsed.ok !== true || parsed.windowId !== target.windowId) {
            return resolve({ ok: false, error: 'quick_unsupported' })
          }
          const labels = validateOcrLabels(parsed.labels, target.windowId)

          if (!labels) return resolve({ ok: false, error: 'quick_unsupported' })

          return resolve({ ok: true, observationId: randomUUID(), labels })
        } catch {
          return resolve({ ok: false, error: 'quick_unsupported' })
        }
      }

      child.once('close', (code) => void finish(code))
      if (!failed) {
        child.stdin?.end(
          JSON.stringify({
            process: { pid: target.appPid, startTime: before.startTime },
            windowId: target.windowId,
            excludedWindows: options.excludedWindows(),
            excludedProcess: process.pid,
            protectedApps: options.protectedApps?.() ?? [],
            maxLabels: QUICK_LIMITS.ocrMaxLabels,
            timeoutMs,
            ...(accurate ? { accurate } : {}),
            ...(near ? { near } : {}),
          }) + '\n',
        )
      }
    })
  }
}
