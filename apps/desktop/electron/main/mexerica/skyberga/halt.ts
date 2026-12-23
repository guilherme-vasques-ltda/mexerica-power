// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Executors that run outside the session, such as a batch inside Chrome. A pause has to reach them, and
// it only counts as paused once each one answered that it stopped.
import type { SkybergaSessionController } from './session-controller.ts'

/** Longer than this without an answer, and the stop is not confirmed. */
export const HALT_MS = 3000

export type Halt = 'running' | 'stopping' | 'stopped' | 'unconfirmed'
/** Stop, or whatever ends the session without saying why; 30 minutes unused; the app closing. */
export type EndReason = 'stop' | 'idle' | 'closed'
export type HaltHook = {
  /**
   * Called once per pause, and has to settle: until it does, neither `go` nor another `stop` comes.
   * Rejects when it cannot confirm that the executor stopped.
   */
  stop: () => Promise<void>
  /** The person pressed Continue in this same session, and `stop` is over. Nothing else calls it. */
  go: () => void
  /**
   * The session ended or the app is closing, paused or not. Never lets paused work go on.
   * Comes at once, even with `stop` in course, whose answer no longer counts.
   */
  end: (reason: EndReason) => void
}
type Held = {
  hook: HaltHook
  answer: Halt
  /** From the moment `stop` is called until `go` or `end`. */
  held: boolean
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

  function safely(call: () => void) {
    try {
      call()
    } catch (error) {
      console.warn('[skyberga] a pause callback failed', error)
    }
  }

  function answered(held: Held, answer: Halt) {
    if (held.answer === answer) return
    held.answer = answer
    for (const listener of listeners) safely(listener)
  }

  async function stop(held: Held) {
    const turn = Symbol('stop')
    const settled = (answer: Halt) => {
      if (held.stopping === turn) answered(held, answer)
    }

    held.held = true
    held.stopping = turn
    const timer = setTimeout(settled, haltMs, 'unconfirmed')
    let answer: Halt = 'stopped'

    try {
      const asked = held.hook.stop()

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
    if (!hooks.has(held) || held.stopping || paused === held.held) return
    if (paused) {
      void stop(held)

      return
    }
    held.held = false
    safely(held.hook.go)
    answered(held, 'running')
  }

  function end(reason: EndReason) {
    if (session === null) return
    session = null
    paused = false
    for (const held of hooks) {
      held.held = false
      held.stopping = null
      safely(() => held.hook.end(reason))
      answered(held, 'running')
    }
  }

  const unsubscribe = controller.subscribe((snapshot) => {
    if (snapshot.state === 'stopped' || snapshot.sessionId !== session) end('stop')
    if (snapshot.state === 'stopped') return
    session = snapshot.sessionId
    // Only Continue takes a paused session to idle. Pointing leaves the pause and comes back to it.
    if (snapshot.state === 'paused_human') paused = true
    else if (snapshot.state === 'idle') paused = false
    for (const held of hooks) follow(held)
  })

  return {
    onHalt(hook: HaltHook): () => void {
      const held: Held = { hook, answer: 'running', held: false, stopping: null }

      hooks.add(held)
      follow(held)

      return () => {
        hooks.delete(held)
      }
    },
    /** What the person may be told: "paused" only once every executor stopped. */
    halt(): Halt {
      if (!paused) return 'running'
      const answers = [...hooks].map((held) => held.answer)

      if (answers.some((answer) => answer === 'stopping' || answer === 'running')) return 'stopping'

      return answers.includes('unconfirmed') ? 'unconfirmed' : 'stopped'
    },
    onHaltChange(listener: () => void): () => void {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    /** For who ends the session for another reason than Stop, right before ending it. */
    end,
    dispose() {
      unsubscribe()
      end('closed')
      hooks.clear()
      listeners.clear()
    },
  }
}
