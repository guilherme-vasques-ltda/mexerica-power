// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Reads the message about to go: the text of its field and, on a Mac, what waits beside it.
import { execFile } from 'node:child_process'

import { isBounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { besideOf, placesOf } from './message-beside.ts'

import type { Bounds } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { MessageFrom } from './execution-adapter.ts'
import type { Around } from './message-parts.ts'
import type { MessageRead } from './message-text.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

type InPlace = {
  at: { pid: number; startTime: string; windowId: number }
  frame: Bounds
  behind: boolean
  tab?: string
  bundle?: string
}
export type Pictures = {
  executable: string
  excludedWindows: () => readonly number[]
  protectedApps: () => readonly string[]
  /** Whether macOS is what keeps the window from being seen: it is for the person to allow. */
  unseen: (now: boolean) => void
}

/** The message about to go, or null when it was not read. Only this process gets it. */
async function readNativeMessage(
  executable: string,
  target: InPlace['at'] & { behind: boolean },
  from: MessageFrom,
  signal: AbortSignal,
) {
  if (signal.aborted) return null

  return new Promise<{ text: string; around?: Around } | null>((resolve) => {
    const child = execFile(
      executable,
      ['--read-message'],
      { encoding: 'utf8', timeout: 750, maxBuffer: 1024 * 1024, signal },
      (error, out) => {
        if (error || signal.aborted) return resolve(null)
        try {
          const { text, around } = JSON.parse(out) as { text?: unknown; around?: Around }

          resolve(typeof text === 'string' ? { text, around } : null)
        } catch {
          resolve(null)
        }
      },
    )

    child.stdin?.on('error', () => resolve(null))
    child.stdin?.end(JSON.stringify({ ...target, ...from }) + '\n')
  })
}

/**
 * What the window draws near the field and no part of it tells of. Null when there is no picture,
 * and `denied` when macOS does not allow one, or is asking the person about it.
 */
function readDrawn(
  pictures: Pictures,
  { at, frame }: InPlace,
  around: Around,
  signal: AbortSignal,
) {
  const { bounds, known } = placesOf(around, frame)

  if (!isBounds(bounds)) return Promise.resolve(null)

  return new Promise<Bounds[] | 'denied' | null>((resolve) => {
    const child = execFile(
      pictures.executable,
      ['--drawn'],
      { encoding: 'utf8', timeout: 2500, maxBuffer: 256 * 1024, signal },
      (error, out, why) => {
        if (signal.aborted) return resolve(null)
        if (error) return resolve(why.trim() === 'permission' ? 'denied' : null)
        try {
          const found: unknown = JSON.parse(out)

          resolve(Array.isArray(found) && found.every(isBounds) ? found : null)
        } catch {
          resolve(null)
        }
      },
    )

    child.stdin?.on('error', () => resolve(null))
    child.stdin?.end(
      JSON.stringify({
        process: { pid: at.pid, startTime: at.startTime },
        windowId: at.windowId,
        bounds,
        excludedWindows: pictures.excludedWindows(),
        excludedProcess: process.pid,
        protectedApps: pictures.protectedApps(),
        grid: false,
        known,
      }) + '\n',
    )
  })
}

export function messageReader(
  executor: string,
  pictures: Pictures,
  inPlace: (target: SurfaceIdentity, signal: AbortSignal, act: boolean) => Promise<InPlace | null>,
) {
  /** A picture was taken, which is when macOS may ask the person whether it still can be. */
  let pictured = false

  const readMessage = async (
    target: SurfaceIdentity,
    from: MessageFrom,
    signal: AbortSignal,
  ): Promise<MessageRead> => {
    const windows = process.platform === 'win32'

    if (process.platform !== 'darwin' && !(windows && from.draft && from.tab)) return null
    const there = await inPlace(target, signal, windows)

    if (
      !there ||
      (windows && (there.behind || there.bundle !== 'msedge' || there.tab !== from.tab))
    )
      return null
    const readText = () =>
      readNativeMessage(executor, { ...there.at, behind: there.behind }, from, signal)
    const read = await readText()

    if (!read) return null
    const { text, around } = read

    if (windows) return (await inPlace(target, signal, true))?.tab === from.tab ? text : null
    if (from.alone) return text
    if (!around) return { text, beside: { names: null, mark: '' } }
    const told = besideOf({ ...around, drawn: null })

    // The picture only adds doubt, so it is not taken when there already is one.
    if (!told.names) return { text, beside: told }

    pictured = false
    const drawn = await readDrawn(pictures, there, around, signal)

    pictures.unseen(drawn === 'denied')
    if (!drawn || drawn === 'denied') return { text, beside: { names: null, mark: told.mark } }
    pictured = true

    // Taking the picture leaves time to type or attach: what goes is what is there after it.
    const now = await readText()

    if (!now?.around) return { text, beside: { names: null, mark: told.mark } }

    return { text: now.text, beside: besideOf({ ...now.around, drawn }) }
  }

  return {
    readMessage,
    /** A message did not go: says so when what macOS asks about the picture is in the way. */
    unsent: () => {
      if (!pictured) return
      pictured = false
      execFile(
        pictures.executable,
        ['--asks'],
        { encoding: 'utf8', timeout: 750 },
        (error, out) => {
          if (!error && out.trim() === 'true') pictures.unseen(true)
        },
      )
    },
  }
}
