// Live asks what window is in front many times a second, and starting the helper for each answer
// holds the process that also receives the Pause button (MEP-1926). Here one helper stays on while
// someone asks. Its answer counts only while it is fresh. An old one is no answer, and the window is
// looked at again meanwhile, without holding the process either.
import type { ChildProcess } from 'node:child_process'

/** The helper looks about every 100 ms; an older answer is not used. */
const FRESH_MS = 300
const IDLE_MS = 2_000
const RESTART_MS = 1_000
const LONGEST_LINE = 65_536

type Watcher = Pick<ChildProcess, 'stdout' | 'once' | 'kill'>
type Options<T> = {
  launch: () => Watcher
  parse: (value: unknown) => T | null
  /** One look of its own, for when the helper has no fresh answer. */
  look: () => Promise<T | null>
  now?: () => number
}

export function createSurfaceWatch<T>({ launch, parse, look, now = Date.now }: Options<T>) {
  let watcher: Watcher | undefined
  let latest: { at: number; surface: T | null } | undefined
  let looking = false
  let told = 0
  let asked = 0
  let startedAt = -Infinity
  let idle: ReturnType<typeof setInterval> | undefined

  function stop() {
    const old = watcher

    watcher = undefined
    latest = undefined
    told++
    clearInterval(idle)
    old?.kill()
  }

  /** What the helper says while this look runs is newer, so it wins. */
  function lookAgain() {
    if (looking) return
    looking = true
    const at = now()
    const before = told

    void look()
      .catch(() => null)
      .then((surface) => {
        looking = false
        if (told === before) latest = { at, surface }
      })
  }

  function receive(line: string) {
    told++
    try {
      const { at, surface } = JSON.parse(line) as { at?: unknown; surface?: unknown }

      latest = typeof at === 'number' ? { at, surface: surface ? parse(surface) : null } : undefined
    } catch {
      latest = undefined
    }
  }

  function start() {
    startedAt = now()
    const own = launch()
    let buffer = ''
    const ended = () => {
      if (watcher === own) stop()
    }

    watcher = own
    own.once('error', ended)
    own.once('exit', ended)
    own.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      if (watcher !== own) return
      const lines = (buffer + chunk).split('\n')

      buffer = lines.pop() ?? ''
      // Only the last answer matters; the ones before it are already old.
      const last = lines.at(-1)

      if (last !== undefined) receive(last)
      if (buffer.length > LONGEST_LINE) stop()
    })
    idle = setInterval(() => {
      if (now() - asked > IDLE_MS) stop()
    }, IDLE_MS)
    idle.unref()
  }

  return {
    read(): T | null {
      asked = now()
      if (!watcher && asked - startedAt >= RESTART_MS) {
        try {
          start()
        } catch {
          stop()
        }
      }
      const age = latest ? asked - latest.at : Infinity

      if (latest && age >= 0 && age <= FRESH_MS) return latest.surface
      lookAgain()

      return null
    },
    stop,
  }
}
