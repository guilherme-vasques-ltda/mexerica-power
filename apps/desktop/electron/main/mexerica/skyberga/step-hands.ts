// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 310] -- One hand for every kind of step. */
// The hands behind work in several steps: the same gate, resolver, executor and fixed lock as Live.
import { randomUUID } from 'node:crypto'

import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { actionOutcome } from '../../skyberga/live/live-tool-bridge.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { windowSelector } from './driver-window.ts'
import { pauseFor, watchFor } from './step-evidence.ts'
import { sameSurface } from './safety-gate.ts'
import { inTab } from './step-tab.ts'
import type { InTab } from './step-tab.ts'
import { placeOf, sightOf } from './window-view.ts'
import { finishSave } from './save-sheet.ts'
import type { fileMark } from './save-sheet.ts'
import { showsPage } from './recipient.ts'
import { directOf, nameFieldOf } from './step-name.ts'
import { opens } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { LongReads } from './driver-read.ts'
import type { LiveDirectStep, StillThere } from './live-actions.ts'
import type { CaptureAdmission, SurfaceIdentity, WindowAddress } from './safety-gate.ts'
import type { Place, Shown } from './step-place.ts'
import type { DraftCheck, MessageProbe, StepBinding } from './step-draft.ts'
import type { StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type {
  ActionIntent,
  ActionResult,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

type StepResult = Awaited<ReturnType<typeof finishSave>> & { tab?: string; another?: true }
type Deps = {
  allowAct: () => boolean
  appsAllowed: () => boolean
  checkCapture: (grant: SkybergaGrant) => CaptureAdmission
  written?: ReturnType<typeof fileMark>
  checkDraft: (
    target: StepWindow,
    draft: DraftCheck,
    keys: string | undefined,
    signal: AbortSignal,
  ) => Promise<boolean>
  knownWindow?: (target: WindowAddress) => StepWindow | null
  /** The control that takes the next key, as the fixed lock reads it. */
  focus: (target: WindowAddress) => AxFacts | null
  metadata: (target: WindowAddress) => Parameters<typeof windowSelector>[0] | null
  snapshot: LongReads &
    ((
      read: { grant: SkybergaGrant; target: WindowAddress; readFields?: boolean },
      signal: AbortSignal,
      probe?: MessageProbe,
    ) => Promise<AxSnapshot | null>)
  direct: (
    step: LiveDirectStep,
    grant: SkybergaGrant,
    signal: AbortSignal,
    there: StillThere,
  ) => Promise<ToolOutcome>
  submit: (
    intent: ActionIntent,
    turnId: string,
    only: StepBinding & { signal: AbortSignal },
  ) => Promise<ActionResult>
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
    { selector, step, ends }: Extract<WorkStep, { direct: null }>,
    grant: SkybergaGrant,
    turnId: string,
    signal: AbortSignal,
    place: InTab<Shown> | null,
  ): Promise<StepResult> {
    const nothing = (reason: Parameters<typeof refused>[0]) => ({
      outcome: refused(reason),
      sent: false,
    })
    const admitted = deps.checkCapture(grant)

    if (admitted.kind === 'busy_human') return nothing('person_busy')
    if (admitted.kind === 'policy_denied') return nothing('protected_app')
    if (admitted.kind === 'allowed' && place && !sameSurface(admitted.surface, place.window))
      return nothing('target_changed')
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
    let locked = false

    try {
      const result = await deps.submit(intent, turnId, {
        signal,
        counted: ends !== null,
        goesOn: ends === null,
        retried: true,
        onLocked: () => {
          locked = true
        },
        ...place?.binding,
        ...(place?.draft && ends === 'send' && { draft: place.draft }),
      })

      if (locked) return nothing('locked')

      return { outcome: actionOutcome(result), sent: result.verification !== 'not_dispatched' }
    } finally {
      deps.finishTurn(grant, turnId)
    }
  }

  /** `place`: the only window, and what it has to show, where this step may land. */
  async function perform(
    step: WorkStep,
    grant: SkybergaGrant,
    turnId: string,
    signal: AbortSignal,
    place: InTab<Shown> | null,
  ): Promise<StepResult> {
    const planned = directOf(step)

    if (!planned)
      return control(step as Extract<WorkStep, { direct: null }>, grant, turnId, signal, place)
    const live = deps.signalFor(grant)

    if (!live) return { outcome: refused('live_paused'), sent: false }
    const either = AbortSignal.any([signal, live])
    const action =
      planned.action === 'keys' && step.ends === 'send' && place?.draft
        ? { ...planned, draft: place.draft }
        : planned
    const there: StillThere = async (surface) => {
      // What was meant for a name field goes out only while that field is what is in front.
      if (step.name && !deps.focus(surface)?.nameField) return false
      if (!place) return true
      if (!sameSurface(surface, place.window)) return false
      if (!place.content) return true
      const state = await read(grant, either).catch(() => null)

      return state !== null && placeOf(state) === place.content && !there.moved?.(state.tab)
    }

    if (planned.action !== 'window_scroll') there.moved = place?.binding?.moved
    const outcome = await deps.direct(action, grant, either, there)

    if (either.aborted && !outcome.ok && outcome.reason === 'unconfirmed' && !opens(step))
      return { outcome: refused('cancelled'), sent: true }
    if (planned.action === 'open_url' && (outcome.ok || outcome.reason === 'unconfirmed')) {
      const wanted = new URL(planned.url).origin
      const opened = await watchFor(
        async () => {
          const state = await read(grant, either).catch(() => null)

          return state && showsPage(state) && state.site === wanted ? true : null
        },
        either,
        APPEAR,
      )

      return { outcome: opened ? toolDone : refused('unconfirmed'), sent: true }
    }

    return {
      outcome,
      sent: outcome.ok || outcome.reason === 'unconfirmed' || outcome.reason === 'failed',
    }
  }

  return {
    async matchesDraft(step: WorkStep, grant: SkybergaGrant, signal: AbortSignal, place: Place) {
      const live = deps.signalFor(grant)

      if (!live || !place.draft || !deps.allowAct() || !deps.appsAllowed()) return false
      const either = AbortSignal.any([live, signal])
      const here = () => {
        const now = deps.checkCapture(grant)

        return !either.aborted && now.kind === 'allowed' && sameSurface(now.surface, place.window)
      }

      if (!here()) return false
      const keys = step.direct?.action === 'keys' ? step.direct.keys : undefined
      const matches = await deps
        .checkDraft(place.window, place.draft, keys, either)
        .catch(() => false)

      return matches && here()
    },
    async returnTo(target: StepWindow, grant: SkybergaGrant, signal: AbortSignal) {
      if (
        grant.mode !== 'act' ||
        !target.bundleId ||
        !deps.allowAct() ||
        !deps.appsAllowed() ||
        signal.aborted ||
        deps.checkCapture(grant).kind !== 'allowed'
      )
        return false
      const live = deps.signalFor(grant)

      if (!live || live.aborted) return false
      const known = deps.knownWindow?.(target)

      if (!known || known.bundleId !== target.bundleId || !sameSurface(known, target)) return false
      const either = AbortSignal.any([signal, live])
      const outcome = await deps.direct(
        { action: 'switch_app', app: target.bundleId },
        grant,
        either,
        async () => false,
      )

      return !either.aborted && outcome.ok
    },
    readWhole: (window: WindowAddress | null) => deps.snapshot.readWhole(window),
    nameField: (grant: SkybergaGrant) => nameFieldOf(deps.checkCapture(grant), deps.focus),
    /** The window in front, when it may be worked on. */
    here(grant: SkybergaGrant): SurfaceIdentity | null {
      const admitted = deps.checkCapture(grant)

      return admitted.kind === 'allowed' ? admitted.surface : null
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
    async look(grant: SkybergaGrant, signal: AbortSignal, textAt?: (place: Place) => string) {
      const admitted = deps.checkCapture(grant)

      if (admitted.kind !== 'allowed') return null
      const target = admitted.surface
      const expected = textAt?.({ window: target, content: null })
      const probe = expected ? { expected } : undefined
      const readFields = grant.mode !== 'show' && deps.appsAllowed() && deps.allowAct()
      const state = await deps.snapshot({ grant, target, readFields }, signal, probe)

      // Read across a pause, it may be of what the person opened meanwhile.
      if (!state || signal.aborted) return null
      const now = deps.checkCapture(grant)
      const sight = sightOf(state, probe)

      return now.kind === 'allowed' && sameSurface(now.surface, sight.window) ? sight : null
    },
    async run(...args: Parameters<typeof perform>): Promise<StepResult> {
      const [step, grant, turnId, signal, place] = args

      if (grant.mode === 'show') return { outcome: refused('show_mode'), sent: false }
      if (!deps.allowAct()) return { outcome: refused('actions_disabled'), sent: false }
      if (!deps.appsAllowed()) return { outcome: refused('apps_off'), sent: false }
      const send = () => inTab(place, (held) => perform(step, grant, turnId, signal, held))

      if (!step.saveAs) return send()
      if (!place) return { outcome: refused('target_changed'), sent: false }
      const front = () => deps.checkCapture(grant)

      return finishSave(step.saveAs, place.window, send, front, deps.written, signal)
    },
  }
}
