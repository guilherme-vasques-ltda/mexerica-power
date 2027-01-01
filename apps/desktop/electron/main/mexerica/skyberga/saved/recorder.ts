// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What was just done on this computer, in memory and for a few minutes: what "this" is in "save
// this as good morning". It keeps the steps that worked and never a secret.
import { isSavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

import { asksAgain, instantStep, leavesNothing } from './instant-step.ts'
import { savedStepOf, unsavable } from './savable.ts'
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

      if (!again) current.steps.push(step)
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
      const reached = steps.slice(0, over.length)

      if (last?.reason === 'locked') return spoil('secret')
      if (reached.some(({ ends }) => ends)) return spoil('ends')
      if (report.status !== 'done' && report.status !== 'failed') {
        if (over.length || report.status === 'uncertain') spoil('other')

        return
      }
      const done = over.flatMap(({ index, status }) =>
        status === 'failed' ? [] : [savedStepOf(steps[index]!)],
      )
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
    /** Something was done in a way no saved request can do again. */
    spoil,
    clear,
    /** What "this" is now. */
    now(): { steps: SavedStep[] } | { why: Unsavable } {
      if (!chain || chain.account !== deps.account() || now() - chain.at > KEPT_MS)
        return { why: 'nothing' }
      if (chain.why) return { why: chain.why }

      return chain.steps.length ? { steps: [...chain.steps] } : { why: 'nothing' }
    },
    dispose: clear,
  }
}

export type SkybergaRecorder = ReturnType<typeof createSavedRecorder>
