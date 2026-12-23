// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The hands behind work in several steps: the same gate, resolver, executor and fixed lock as Live.
import { randomUUID } from 'node:crypto'

import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { actionOutcome } from '../../skyberga/live/live-tool-bridge.ts'
import { refused } from '../../skyberga/live/live-transport.ts'
import { windowSelector } from './driver-window.ts'
import { pauseFor, watchFor } from './step-evidence.ts'
import { windowView } from './window-view.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { LiveDirectStep } from './live-actions.ts'
import type { CaptureAdmission, WindowAddress } from './safety-gate.ts'
import type { StepResult } from './step-work.ts'
import type { WorkStep } from './work-step.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type {
  ActionIntent,
  ActionResult,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

type Deps = {
  allowAct: () => boolean
  appsAllowed: () => boolean
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  metadata: (target: WindowAddress) => Parameters<typeof windowSelector>[0] | null
  snapshot: (
    read: { grant: SkybergaGrant; target: WindowAddress },
    signal: AbortSignal,
  ) => Promise<AxSnapshot | null>
  direct: (step: LiveDirectStep, grant: SkybergaGrant, signal: AbortSignal) => Promise<ToolOutcome>
  submit: (intent: ActionIntent, turnId: string) => Promise<ActionResult>
  finishTurn: (grant: SkybergaGrant, turnId: string) => void
  /** Aborts when this grant is paused, replaced or ended. */
  signalFor: (grant: SkybergaGrant) => AbortSignal | null
}

/** A page or an app may take this long to show what the next step needs. */
const APPEAR = { watchMs: 8000, pollMs: 250 }
const plain = (text: string | undefined) =>
  (text ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()

export function createStepHands(deps: Deps) {
  async function read(grant: SkybergaGrant, signal: AbortSignal): Promise<AxSnapshot | null> {
    const admitted = deps.checkCapture(grant)

    return admitted.kind === 'allowed'
      ? deps.snapshot({ grant, target: admitted.surface }, signal)
      : null
  }

  async function control(
    { selector, step }: Extract<WorkStep, { direct: null }>,
    grant: SkybergaGrant,
    turnId: string,
  ): Promise<StepResult> {
    const nothing = (reason: Parameters<typeof refused>[0]) => ({
      outcome: refused(reason),
      sent: false,
    })
    const admitted = deps.checkCapture(grant)

    if (admitted.kind === 'busy_human') return nothing('person_busy')
    if (admitted.kind === 'policy_denied') return nothing('protected_app')
    const metadata = admitted.kind === 'allowed' ? deps.metadata(admitted.surface) : null

    if (!metadata) return nothing('screen_unavailable')
    const target = windowSelector(metadata, 'work-selector')
    const intent = {
      grant,
      requestId: randomUUID(),
      browser: null,
      action: step.action,
      args: step.args,
      target: { ...target, semantic: { ...target.semantic, ...selector } },
    }

    if (!isActionIntent(intent)) return nothing('invalid_request')
    try {
      const result = await deps.submit(intent, turnId)

      return { outcome: actionOutcome(result), sent: result.verification !== 'not_dispatched' }
    } finally {
      deps.finishTurn(grant, turnId)
    }
  }

  return {
    here(grant: SkybergaGrant) {
      const admitted = deps.checkCapture(grant)

      return admitted.kind === 'allowed'
        ? (admitted.surface.bundleId ?? admitted.surface.appName)
        : null
    },
    async run(
      step: WorkStep,
      grant: SkybergaGrant,
      turnId: string,
      signal: AbortSignal,
    ): Promise<StepResult> {
      const refusal =
        grant.mode === 'show'
          ? 'show_mode'
          : !deps.allowAct()
            ? 'actions_disabled'
            : deps.appsAllowed()
              ? null
              : 'apps_off'

      if (refusal) return { outcome: refused(refusal), sent: false }
      if (!step.direct) return control(step, grant, turnId)
      const live = deps.signalFor(grant)

      if (!live) return { outcome: refused('live_paused'), sent: false }
      const outcome = await deps.direct(step.direct, grant, AbortSignal.any([signal, live]))

      return {
        outcome,
        sent: outcome.ok || outcome.reason === 'unconfirmed' || outcome.reason === 'failed',
      }
    },
    async appears({ selector }: WorkStep, grant: SkybergaGrant, signal: AbortSignal) {
      if (!selector) {
        await pauseFor(APPEAR.pollMs * 2, signal)

        return !signal.aborted
      }
      const wanted = plain(selector.redactedLabel)
      const seen = await watchFor(
        async () => {
          const state = await read(grant, signal).catch(() => null)
          const found = state?.nodes.some(
            ({ role, label, title, description }) =>
              role === selector.role &&
              (!wanted || [label, title, description].some((text) => plain(text).includes(wanted))),
          )

          return found ? true : null
        },
        signal,
        APPEAR,
      )

      return seen === true
    },
    async look(grant: SkybergaGrant, signal: AbortSignal) {
      const state = await read(grant, signal)

      return state && windowView(state)
    },
  }
}
