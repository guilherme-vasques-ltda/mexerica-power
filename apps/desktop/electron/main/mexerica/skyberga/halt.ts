// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Executors that run outside the session, such as a batch inside Chrome. A pause has to reach them, and
// it only counts as paused once each one answered that it stopped.
import type { Halt } from '../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaSessionController } from './session-controller.ts'

/** Longer than this without an answer, and the stop is not confirmed. */
export const HALT_MS = 3000

export type HaltHook = {
  /**
   * Called once per pause, and has to settle: until it does, neither `go` nor another `stop` comes.
   * Rejects when it cannot confirm that the executor stopped. After it settles and until `go` or
   * `end`, `report` says when that changes; at any other time it does nothing.
   */
  stop: (report: (stopped: boolean) => void) => Promise<void>
  /**
   * The person pressed Continue, or a lost connection came back, in this same session, and `stop`
   * is over. Nothing else calls it.
   */
  go: () => void
  /**
   * Stop, 30 minutes unused or the app closing, paused or not: end the work of this session and never
   * take it up again. Work that does not belong to the session is not touched.
   * Comes at once, even with `stop` in course, whose answer no longer counts.
   */
  end: () => void
}
type Held = {
  hook: HaltHook
  answer: Halt
  /** The `stop` in force, from the moment it is called until `go` or `end`. */
  held: symbol | null
  stopping: symbol | null
}

export function createHalt(
  controller: Pick<SkybergaSessionController, 'subscribe'>,
  haltMs = HALT_MS,
) {
  const hooks = new Set<Held>()
  const listeners = new Set<() => void>()
  let session: string | null = null
  let paused = false
  let told: Halt = 'running'

  function safely(call: () => void) {
    try {
      call()
    } catch (error) {
      console.warn('[skyberga] a pause callback failed', error)
    }
  }

  /** What the person may be told: "paused" only once every executor stopped. */
  function now(): Halt {
    if (!paused) return 'running'
    const answers = [...hooks].map((held) => held.answer)

    if (answers.some((answer) => answer === 'stopping' || answer === 'running')) return 'stopping'

    return answers.includes('unconfirmed') ? 'unconfirmed' : 'stopped'
  }

  function tell() {
    if (told === now()) return
    told = now()
    for (const listener of listeners) safely(listener)
  }

  function answered(held: Held, answer: Halt) {
    held.answer = answer
    tell()
  }

  async function stop(held: Held) {
    const turn = Symbol('stop')
    const settled = (answer: Halt) => {
      if (held.stopping === turn) answered(held, answer)
    }

    held.held = turn
    held.stopping = turn
    const timer = setTimeout(settled, haltMs, 'unconfirmed')
    let answer: Halt = 'stopped'

    try {
      const asked = held.hook.stop((stopped) => {
        if (held.held === turn && !held.stopping)
          answered(held, stopped ? 'stopped' : 'unconfirmed')
      })

      answered(held, 'stopping')
      await asked
    } catch {
      answer = 'unconfirmed'
    }
    clearTimeout(timer)
    settled(answer)
    if (held.stopping !== turn) return
    held.stopping = null
    follow(held)
  }

  /** Brings one executor to where the session is, one call at a time. */
  function follow(held: Held) {
    if (!hooks.has(held) || held.stopping || paused === (held.held !== null)) return
    if (paused) {
      void stop(held)

      return
    }
    held.held = null
    safely(held.hook.go)
    answered(held, 'running')
  }

  function end() {
    if (session === null) return
    session = null
    paused = false
    for (const held of hooks) {
      held.held = null
      held.stopping = null
      safely(held.hook.end)
      answered(held, 'running')
    }
    tell()
  }

  const unsubscribe = controller.subscribe((snapshot) => {
    if (snapshot.state === 'stopped' || snapshot.sessionId !== session) end()
    if (snapshot.state === 'stopped') return
    session = snapshot.sessionId
    // Only Continue takes a paused session to idle. Pointing leaves the pause and comes back to it.
    if (snapshot.state === 'paused_human') paused = true
    else if (snapshot.state === 'idle') paused = false
    for (const held of hooks) follow(held)
    tell()
  })

  return {
    onHalt(hook: HaltHook): () => void {
      const held: Held = { hook, answer: 'running', held: null, stopping: null }

      hooks.add(held)
      follow(held)

      return () => {
        hooks.delete(held)
        tell()
      }
    },
    halt: now,
    onHaltChange(listener: () => void): () => void {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      unsubscribe()
      end()
      hooks.clear()
      listeners.clear()
    },
  }
}
