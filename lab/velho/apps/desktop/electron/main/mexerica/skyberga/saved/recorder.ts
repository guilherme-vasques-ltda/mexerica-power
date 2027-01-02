// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What was just done on this computer, in memory and for a few minutes: what "this" is in "save
// this as good morning". It keeps the steps that worked and never a secret.
import { isSavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

import { asksAgain, instantStep, leavesNothing } from './instant-step.ts'
import { savedStepOf, typesSecret, unsavable } from './savable.ts'
import { stepHoldsSecret } from './secrets.ts'

import type { SavedStep, Unsavable } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { WorkReport } from '../step-left.ts'
import type { WorkStep } from '../work-step.ts'
import type { Target } from './read-step.ts'

/** Requests this close to each other are one "this". */
export const CHAIN_MS = 3 * 60_000
/** What nobody saved is forgotten. */
export const KEPT_MS = 10 * 60_000

type Chain = { account: string; at: number; steps: SavedStep[]; why: Unsavable | null }

export function createSavedRecorder(
  deps: { account: () => string | null; target: Target; changed: () => void },
  now: () => number = Date.now,
) {
  let chain: Chain | null = null
  let forget: ReturnType<typeof setTimeout> | undefined
  /** How many steps of the work going on were over when the person typed a password. */
  let typedAt: number | null = null

  /** The chain this action belongs to. One that cannot be saved stays so to its end. */
  function open(): Chain | null {
    const account = deps.account()

    if (!account) return null
    if (!chain || chain.account !== account || now() - chain.at > CHAIN_MS)
      chain = { account, at: now(), steps: [], why: null }
    chain.at = now()
    clearTimeout(forget)
    forget = setTimeout(clear, KEPT_MS)
    forget.unref?.()

    return chain
  }

  function clear() {
    clearTimeout(forget)
    if (!chain) return
    chain = null
    deps.changed()
  }

  function spoil(why: Unsavable) {
    const current = open()

    if (!current) return
    current.why ??= why
    current.steps = []
    deps.changed()
  }

  function add(steps: readonly SavedStep[]) {
    const current = open()

    if (!current || current.why) return
    for (const step of steps) {
      if (stepHoldsSecret(step)) return spoil('secret')
      const last = current.steps.at(-1)
      const again =
        last?.action === 'open_app' && step.action === 'open_app' && last.app === step.app

      // Opening something else, the password was of something else too.
      if (last?.action === 'yours' && (step.action === 'open_app' || step.action === 'volume'))
        current.steps.pop()
      if (!again && !(last?.action === 'yours' && step.action === 'yours')) current.steps.push(step)
    }
    const problem = unsavable(current.steps)

    if (problem && problem.why !== 'nothing') return spoil(problem.why)
    deps.changed()
  }

  return {
    /** A job of the step engine is over. */
    job(steps: readonly WorkStep[], report: WorkReport) {
      const over = report.steps
      const last = over.at(-1)

      const mine = typedAt

      typedAt = null
      const stops = last?.reason === 'locked' && typesSecret(steps[last.index]!)

      if (last?.reason === 'locked' && !stops) return spoil('secret')
      // The person does that step by hand, and without it the rest would be another request.
      if (last?.reason === 'protected_app') return spoil('other')
      if (report.status !== 'done' && report.status !== 'failed') {
        if (over.length || report.status === 'uncertain') spoil('other')

        return
      }
      const done = over.flatMap(({ index, status }) =>
        status === 'failed' ? [] : [savedStepOf(steps[index]!)],
      )

      if (mine !== null) done.splice(mine, 0, { action: 'yours' })
      if (stops) done.push({ action: 'yours' })
      const why = done.find((step) => typeof step === 'string')

      if (why) spoil(why)
      else if (done.length) add(done.filter(isSavedStep))
    },
    /** An instant command worked. "Again" is the same as before once more. */
    async instant(text: string, intent: string) {
      if (leavesNothing(intent)) return
      const repeated = asksAgain(text) ? chain?.steps.at(-1) : null
      const step = repeated ?? instantStep(text)
      // "Open YouTube" may have opened the site.
      const found = step?.action === 'open_app' ? await deps.target(step.app) : step

      if (found) add([found])
      else spoil('other')
    },
    add,
    /** The person is typing a password. `at`: how many steps of the work going on are over. */
    yours(at: number | null) {
      if (at !== null) typedAt = at
      else if (chain?.steps.length) add([{ action: 'yours' }])
    },
    /** Something was done in a way no saved request can do again. */
    spoil,
    clear,
    /** What "this" is now. */
    now(): { steps: SavedStep[] } | { why: Unsavable } {
      if (!chain || chain.account !== deps.account() || now() - chain.at > KEPT_MS)
        return { why: 'nothing' }
      if (chain.why) return { why: chain.why }

      const steps = [...chain.steps]

      if (steps.at(-1)?.action === 'yours') steps.pop()

      // With nothing after it there is nothing to go on with.
      return steps.length ? { steps } : { why: 'nothing' }
    },
    dispose: clear,
  }
}

export type SkybergaRecorder = ReturnType<typeof createSavedRecorder>
