// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFile } from 'node:child_process'
import { win32 } from 'node:path'

import { ordinaryOrigin } from './browser-page.ts'
import { sameSurface } from './surface-policy.ts'
import { watchFor } from './step-evidence.ts'

import type { CaptureAdmission, Surface } from './safety-gate.ts'

type Front = Surface & { focused: boolean }

function helper(
  executable: string,
  command: '--edge-context' | '--focus-edge',
  signal: AbortSignal,
  input?: object,
) {
  return new Promise<string | null>((resolve) => {
    const child = execFile(
      executable,
      [command],
      { signal, timeout: input ? 6500 : 750, maxBuffer: 4096, windowsHide: true },
      (error, output) => resolve(error ? null : output),
    )

    child.stdin?.on('error', () => {})
    child.stdin?.end(input && JSON.stringify(input) + '\n')
  })
}

export async function prepareColdEdge(executable: string, url: string, signal: AbortSignal) {
  const { app } = await import('electron')
  const handler = await app.getApplicationInfoForProtocol(url).catch(() => null)
  const path = handler?.path

  if (!path || win32.basename(path).toLowerCase() !== 'msedge.exe' || signal.aborted) return null
  const proof = await helper(executable, '--edge-context', signal)
  const context: object | null = proof ? JSON.parse(proof) : null

  return async (live: AbortSignal) => {
    if (context && !live.aborted)
      await helper(executable, '--focus-edge', live, { ...context, path })
  }
}

export async function withColdFocus(
  signal: AbortSignal,
  focus: (signal: AbortSignal) => Promise<void>,
  confirm: (signal: AbortSignal) => Promise<boolean>,
) {
  const waiting = new AbortController()
  const live = AbortSignal.any([signal, waiting.signal])

  void focus(live).catch(() => {})
  try {
    return (await confirm(live).catch(() => false)) ? 'done' : 'unconfirmed'
  } finally {
    waiting.abort()
  }
}

export async function windowsOpened(
  url: string,
  before: Surface | null,
  signal: AbortSignal,
  probe: (signal: AbortSignal) => Promise<Front | null>,
  admit: () => CaptureAdmission,
) {
  const wanted = new URL(url).origin

  return (
    (await watchFor(
      async () => {
        const front = await probe(signal).catch(() => null)

        if (
          signal.aborted ||
          !front?.focused ||
          front.bundleId !== 'msedge' ||
          (before && sameSurface(before, front)) ||
          ordinaryOrigin(front.pages) !== wanted
        )
          return null
        const access = admit()

        return access.kind === 'allowed' && sameSurface(access.surface, front) ? true : null
      },
      signal,
      { watchMs: 12_000, pollMs: 200 },
    )) === true
  )
}
