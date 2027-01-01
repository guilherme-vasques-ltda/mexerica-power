// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a step changed in the window it acted on. The executor only watches the control it used,
// for an instant; most buttons change something else, or change it later. Read-only.
import { createHash } from 'node:crypto'

import type { AxSnapshot } from './ax-resolver.ts'

export const STEP_WATCH_MS = 1500
const STEP_POLL_MS = 100

/**
 * Digits are folded one by one, so a clock that ticks on its own is never taken for proof, and a
 * number that got longer, as on a calculator, still is.
 */
export const still = (text: string | undefined) => (text ?? '').replace(/\p{Nd}/gu, '#')

/**
 * The numbers a native window only shows, as on a calculator: how long each one is and its signs,
 * never a digit or a word. The driver tells them apart from the controls.
 */
export function numbersShown(observations: unknown): string {
  if (!Array.isArray(observations)) return ''

  return observations
    .flatMap((row: { role?: unknown; value?: unknown; label?: unknown } | null) => {
      const said = row?.role === 'AXStaticText' ? (row.value ?? row.label) : null
      const text = typeof said === 'string' ? said.replace(/[\p{Cf}\s]/gu, '') : ''

      return /\p{Nd}/u.test(text) && /^[\p{Nd}\p{P}\p{S}]{1,64}$/u.test(text) ? [still(text)] : []
    })
    .join(' ')
}

/** One fingerprint of the window's controls. No label leaves this function. */
export function windowTrace(
  snapshot: Pick<AxSnapshot, 'nodes' | 'windowTitle' | 'windowFrame' | 'numbers'>,
): string {
  const { x, y } = snapshot.windowFrame
  const hash = createHash('sha256').update(
    JSON.stringify([still(snapshot.windowTitle), snapshot.numbers ?? '']),
  )

  for (const { role, depth, enabled, frame, label, title, description } of snapshot.nodes)
    hash.update(
      JSON.stringify([
        role,
        depth,
        enabled,
        frame && [frame.x - x, frame.y - y, frame.width, frame.height].map(Math.round),
        [label, title, description].map(still),
      ]),
    )

  return hash.digest('hex')
}

export const savesWith = (keys: string) => /^cmd\+s$/i.test(keys.trim())

/**
 * Whether the title lost the mark an app puts on a document with changes not saved, such as
 * "Note — Edited" or "*Note". It is the only sign of a save that a window shows: any other change
 * after the key, like a dialog asking for a name, is not one.
 */
export function showsSaved(before: string, after: string): boolean {
  const name = after.trim()
  const was = before.trim()

  if (!name || was === name) return false
  if (was.endsWith(name)) return /^[*•●]\s*$/u.test(was.slice(0, -name.length))

  return (
    was.startsWith(name) &&
    /^(?:\s*[*•●]|\s+[-–—]\s+(?:edited|editado|modificado))$/iu.test(was.slice(name.length))
  )
}

export const pauseFor = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)

    signal.addEventListener('abort', done, { once: true })
    if (signal.aborted) done()
  })

/** Asks again until something is seen or the time is up. Null means it was never seen. */
export async function watchFor<T>(
  look: () => Promise<T | null> | T | null,
  signal: AbortSignal,
  { watchMs = STEP_WATCH_MS, pollMs = STEP_POLL_MS } = {},
): Promise<T | null> {
  const end = performance.now() + watchMs

  while (!signal.aborted) {
    const seen = await look()

    if (signal.aborted) return null
    if (seen !== null) return seen
    if (performance.now() >= end) return null
    await pauseFor(pollMs, signal)
  }

  return null
}
