// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Executors that run outside the session, such as a batch inside Chrome. A pause has to reach them, and
// it only counts as paused once each one answered that it stopped.
import type { SkybergaSessionController } from './session-controller.ts'

/** Longer than this without an answer, and the stop is not confirmed. */
export const HALT_MS = 3000

export type Halt = 'running' | 'stopping' | 'stopped' | 'unconfirmed'
export type HaltHook = {
  /** Called once per pause. Rejects when it cannot confirm that the executor stopped. */
  stop: () => Promise<void>
  /** The person continued or the session ended. Never comes before `stop` is over. */
  go: () => void
}
type Held = HaltHook & { answer: Halt; busy: boolean }

export function createHalt(
  controller: Pick<SkybergaSessionController, 'subscribe'>,
  haltMs = HALT_MS,
) {
  const hooks = new Set<Held>()
  const listeners = new Set<() => void>()
  let paused = false

  function answered(hook: Held, answer: Halt) {
    hook.answer = answer
    for (const listener of listeners) listener()
  }

  async function confirmed(hook: Held): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<boolean>((resolve) => {
      timer = setTimeout(resolve, haltMs, false)
    })

    try {
      return await Promise.race([hook.stop().then(() => true), late])
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  /** One at a time for each hook, until it is where the session is. */
  async function follow(hook: Held) {
    if (hook.busy) return
    hook.busy = true
    while (hooks.has(hook) && paused !== (hook.answer !== 'running')) {
      if (paused) {
        answered(hook, 'stopping')
        answered(hook, (await confirmed(hook)) ? 'stopped' : 'unconfirmed')
      } else {
        try {
          hook.go()
        } catch (error) {
          console.warn('[skyberga] an executor did not take the go-ahead', error)
        }
        answered(hook, 'running')
      }
    }
    hook.busy = false
  }

  const unsubscribe = controller.subscribe((snapshot) => {
    const next = snapshot.state === 'paused_human'

    if (next === paused) return
    paused = next
    for (const hook of hooks) void follow(hook)
  })

  return {
    onHalt(hook: HaltHook): () => void {
      const held: Held = { stop: hook.stop, go: hook.go, answer: 'running', busy: false }

      hooks.add(held)
      void follow(held)

      return () => {
        hooks.delete(held)
      }
    },
    /** What the person may be told: "paused" only once every executor stopped. */
    halt(): Halt {
      if (!paused) return 'running'
      const answers = [...hooks].map((hook) => hook.answer)

      if (answers.some((answer) => answer === 'stopping' || answer === 'running')) return 'stopping'

      return answers.includes('unconfirmed') ? 'unconfirmed' : 'stopped'
    },
    onHaltChange(listener: () => void): () => void {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      unsubscribe()
      paused = false
      for (const hook of hooks) void follow(hook)
      listeners.clear()
    },
  }
}
