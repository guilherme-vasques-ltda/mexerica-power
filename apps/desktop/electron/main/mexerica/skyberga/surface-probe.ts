// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { SessionMode } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { WindowAddress } from './safety-gate.ts'

type Pipe = {
  stdin: Writable
  stdout: Readable
  once: (event: 'error' | 'exit', listener: () => void) => unknown
  kill: () => unknown
}
export type Opening = { url: string; opened: boolean }
type Options<T> = {
  launch: () => Pipe
  parse: (value: unknown) => T | null
  now?: () => number
}

const LIMIT_MS = 500

/** Windows and X11 can also probe the window of a background step. */
export const isProbed = (mode: SessionMode) =>
  mode === 'act' || (mode === 'background' && process.platform !== 'darwin')

export function createSurfaceProbe<T>({
  launch,
  parse,
  now = () => performance.now(),
}: Options<T>) {
  let serial = 0
  let child: Pipe | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  let held = false
  const holders = new Set<string>()
  const pending = new Map<number, (sample: T | null) => void>()

  function close() {
    const old = child

    if (old) console.log('FECHA', Math.round(performance.now()), held, pending.size, new Error().stack?.split('\n').slice(2, 4).join(' ').replace(/file:\S+\//gu, ''))

    child = undefined
    for (const finish of pending.values()) finish(null)
    clearTimeout(idle)
    old?.kill()
  }

  function start() {
    const own = launch()
    const stop = () => {
      if (child === own) close()
    }

    child = own
    own.once('exit', stop)
    own.once('error', stop)
    own.stdin.once('error', stop)
    own.stdout.once('error', stop)
    const replies = createInterface({ input: own.stdout })

    replies.once('close', stop)
    replies.on('line', (line) => {
      if (child !== own) return
      if (line.length > 16384) return stop()
      try {
        const { at, surface } = JSON.parse(line)

        pending.get(at)?.(parse(surface))
      } catch {
        stop()
      }
    })

    return own
  }

  /** `opening`: an address, and whether it was opened yet. Only the Mac helper answers about it. */
  function read(
    signal?: AbortSignal,
    target?: WindowAddress,
    opening?: Opening,
  ): Promise<T | null> {
    if (signal?.aborted || pending.size >= 8) return Promise.resolve(null)
    clearTimeout(idle)
    const id = ++serial
    const until = now() + LIMIT_MS
    const asked = performance.now()

    return new Promise((resolve) => {
      const abort = () => finish(null)
      const timer = setTimeout(close, LIMIT_MS)
      const finish = (sample: T | null) => {
        if (performance.now() - asked > 200) console.log('LENTA', Math.round(performance.now() - asked), !!sample)
        clearTimeout(timer)
        pending.delete(id)
        signal?.removeEventListener('abort', abort)
        if (child && !pending.size && !held) {
          idle = setTimeout(close, 2000)
          idle.unref()
        }
        resolve(!signal?.aborted && now() < until ? sample : null)
      }

      pending.set(id, finish)
      signal?.addEventListener('abort', abort, { once: true })
      try {
        const process = child ?? start()

        const parts = [
          id,
          ...(target ? [target.appPid, target.windowId] : []),
          ...(opening
            ? [(opening.opened ? 'at:' : 'open:') + Buffer.from(opening.url).toString('base64')]
            : []),
        ]

        process.stdin.write(parts.join(' ') + '\n')
      } catch {
        close()
      }
    })
  }

  /**
   * While a crop waits, or steps may go on, the same process answers, because it is the one that
   * knows the tab. What it knows goes away with it as soon as neither holds it.
   */
  function hold(on: boolean, by: 'crop' | 'steps' | 'watch' = 'crop') {
    if (on) holders.add(by)
    else holders.delete(by)
    if (held === holders.size > 0) return
    held = !held
    if (held) clearTimeout(idle)
    else if (!pending.size) close()
  }

  return { read, hold, close }
}
