// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 405] -- One hand for every kind of step. */
// The hands behind work in several steps: the same gate, resolver, executor and fixed lock as Live.
import { randomUUID } from 'node:crypto'

import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { atRest, cellCall, leavesSheet, pastesOut } from './engine-cell.ts'
import type { Copied } from './engine-cell.ts'
import { actionOutcome } from '../../skyberga/live/live-tool-bridge.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { windowSelector } from './driver-window.ts'
import { pauseFor, savesWith, watchFor } from './step-evidence.ts'
import { ordinaryOrigin } from './browser-page.ts'
import { sameSurface } from './safety-gate.ts'
import { fitsDate } from './named-alike.ts'
import { hasTabs, inTab } from './step-tab.ts'
import type { InTab } from './step-tab.ts'
import { placeOf, sameWindow, sightOf } from './window-view.ts'
import { finishSave, nameAsked } from './save-sheet.ts'
import type { fileMark } from './save-sheet.ts'
import { waitForOpenedOrigin } from './live-open-url.ts'
import { openedPage } from './opened-page.ts'
import type { AskPage } from './opened-page.ts'
import { directOf, nameFieldOf } from './step-name.ts'
import { createReadBack } from './step-read-back.ts'
import { aimKey } from './aim.ts'
import { namesOf } from './beside.ts'
import { pressesAnswer } from './approve-step.ts'
import { questionOf } from './step-activity.ts'
import type { Seen } from './step-activity.ts'
import { returnThatSends } from './return-question.ts'
import { opens } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { AxFacts } from './confirm-policy.ts'
import type { LongReads } from './driver-read.ts'
import type { LiveDirectStep, StillThere } from './live-actions.ts'
import type { SurfaceIdentity, WindowAddress } from './safety-gate.ts'
import type { Place, Shown } from './step-place.ts'
import type { ReadBackDeps } from './step-read-back.ts'
import type { MessageProbe, StepBinding } from './step-draft.ts'
import type { StepWindow } from './window-view.ts'
import type { WorkStep } from './work-step.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'
import type {
  ActionIntent,
  ActionResult,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

type StepResult = Awaited<ReturnType<typeof finishSave>> & {
  tab?: string
  another?: true
  askedName?: true
  /** What came to the front is a page that nobody has seen. */
  unseen?: true
}
type Deps = ReadBackDeps & {
  /** Whether this computer's helper can read a field back. */
  readsBack: boolean
  written?: ReturnType<typeof fileMark>
  knownWindow?: (target: WindowAddress) => (StepWindow & { pages?: unknown }) | null
  /** The control that takes the next key, as the fixed lock reads it. */
  focus: (target: WindowAddress) => AxFacts | null
  /** Why the last replacement was refused, when the Agent does not know all that would go. */
  refusal?: () => 'invalid_request' | 'target_changed' | null
  /** The Agent gets this screen of a window. */
  told?: (target: WindowAddress, controls: readonly { text?: string }[]) => void
  /** The same, also of a window that is behind. */
  cursor?: (target: WindowAddress) => AxFacts | null
  /** Makes the window ready for this control: one that is behind may have to come to the front. */
  reach?: (step: WorkStep, grant: SkybergaGrant, signal: AbortSignal) => Promise<boolean>
  /** Each reading given back, to learn what changes by itself between two requests. */
  seen?: (state: AxSnapshot) => void
  /** What was chosen behind in another request is no longer the place of this one. */
  turn?: (turnId: string) => void
  /** What was copied last. */
  copied?: () => Promise<Copied>
  metadata: (target: WindowAddress) => (Parameters<typeof windowSelector>[0] & Seen) | null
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
  /** Whether the browser that opens addresses is closed right now. */
  browserClosed?: () => Promise<boolean>
  /** What is known of the page in front while an address opens. Asked once before it is opened. */
  pageOpened?: AskPage
  coldOpenProof?: boolean
}

/** A page or an app may take this long to show what the next step needs. */
const APPEAR = { watchMs: 8000, pollMs: 250 }
/** Each look at a page that is loading takes a while by itself. */
const PAGE = { ...APPEAR, pollMs: 100 }
/** A browser that was closed first starts, then loads the page. */
const BROWSER_STARTS = { ...PAGE, watchMs: 40_000 }
const plain = (text: string | undefined) =>
  (text ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()

export function createStepHands(deps: Deps) {
  const readBack = createReadBack(deps)
  /** Whether the last address found the browser closed. */
  let starting = false

  /** Whether the site of an address already handed to the browser is in front. It opens nothing. */
  async function arrives(url: string, grant: SkybergaGrant, signal: AbortSignal) {
    const live = deps.signalFor(grant)

    if (!live) return false

    return waitForOpenedOrigin(
      url,
      AbortSignal.any([signal, live]),
      (active) => read(grant, active),
      starting ? BROWSER_STARTS : PAGE,
    )
  }

  async function read(grant: SkybergaGrant, signal: AbortSignal): Promise<AxSnapshot | null> {
    const admitted = deps.checkCapture(grant)

    return admitted.kind === 'allowed'
      ? deps.snapshot({ grant, target: admitted.surface }, signal)
      : null
  }

  async function control(
    planned: Extract<WorkStep, { direct: null }>,
    grant: SkybergaGrant,
    turnId: string,
    signal: AbortSignal,
    place: InTab<Shown> | null,
  ): Promise<StepResult> {
    const { selector, step, ends } = planned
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

    if (!isActionIntent(intent) || !fitsDate(selector.role, step)) return nothing('invalid_request')
    // A formula that may take the sheet elsewhere is for the person to type.
    if (leavesSheet(intent, metadata.bundleId)) return nothing('locked')
    if (await pastesOut({ names: [selector.redactedLabel] }, metadata.bundleId, deps.copied))
      return nothing('locked')
    if (cellCall(intent, metadata.bundleId, {}) && !atRest(deps.focus(target)))
      return nothing('person_busy')
    let locked = false

    try {
      const result = await deps.submit(intent, turnId, {
        signal,
        ...(ends && {
          agreed: {
            kind: questionOf(planned, { window: metadata }).kind,
            aim: aimKey(planned.aim),
          },
        }),
        held: planned.lands !== undefined,
        goesOn: ends === null,
        retried: true,
        onLocked: () => {
          locked = true
        },
        ...place?.binding,
        ...(place?.draft && ends === 'send' && { draft: place.draft }),
      })

      if (locked) return nothing('locked')
      const replaces = step.action === 'type_text' && step.args.replace

      const why = replaces && result.verification === 'not_dispatched' && deps.refusal?.()

      // Trying again would find the same text.
      if (why) return { ...nothing(why), ...(why === 'target_changed' && { another: true }) }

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

    if (!planned && deps.reach && !(await deps.reach(step, grant, signal)))
      return { outcome: refused('target_changed'), sent: false }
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
    there.asks = (window, focus) =>
      pressesAnswer(step, focus) || returnThatSends(step, window, () => focus) !== null
    there.inList = true
    const look = () => read(grant, either).catch(() => null)
    let page: Awaited<ReturnType<typeof openedPage>> | undefined

    if (planned.action === 'open_url') {
      starting = (await deps.browserClosed?.()) === true
      if (starting && deps.coldOpenProof) there.cold = true
      else {
        page = await openedPage(planned.url, look, deps.pageOpened, either)
        there.came = page.came
      }
    }
    const outcome = await deps.direct(action, grant, either, there)

    if (either.aborted && !outcome.ok && outcome.reason === 'unconfirmed' && !opens(step))
      return { outcome: refused('cancelled'), sent: true }
    if (planned.action === 'open_url' && (outcome.ok || outcome.reason === 'unconfirmed')) {
      if (there.cold) return { outcome, sent: true }
      // With a page of that site there already, something has to say that another took its place.
      const opened = outcome.ok
        ? await page?.settles(starting ? BROWSER_STARTS : PAGE)
        : !page?.hadSite && (await arrives(planned.url, grant, signal))

      return { outcome: opened ? toolDone : refused('unconfirmed'), sent: true }
    }

    const unseen = !outcome.ok && outcome.reason === 'unconfirmed'

    if (unseen && planned.action === 'keys' && savesWith(planned.keys) && place)
      if (await nameAsked(() => read(grant, either), place.window, either))
        return { outcome: toolDone, sent: true, askedName: true }

    return {
      outcome,
      sent: outcome.ok || outcome.reason === 'unconfirmed' || outcome.reason === 'failed',
      ...(there.unseen && { unseen: true }),
    }
  }

  return {
    readsBack: deps.readsBack,
    told: deps.told,
    cursor: deps.cursor ?? deps.focus,
    turn: deps.turn,
    matchesDraft: readBack.matchesDraft,
    message: readBack.message,
    arrives,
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
    /** What the window in front shows, with no field read. */
    async sees(this: void, grant: SkybergaGrant, signal: AbortSignal) {
      const state = await read(grant, signal)

      return state && !signal.aborted ? sightOf(state) : null
    },
    /** The site this window shows, as the browser itself reports it. */
    siteIn(window: StepWindow) {
      const known = hasTabs(window) ? deps.knownWindow?.(window) : null

      return known && sameWindow(known, window) ? ordinaryOrigin(known.pages) : null
    },
    readWhole: (window: WindowAddress | null) => deps.snapshot.readWhole(window),
    nameField: (grant: SkybergaGrant) => nameFieldOf(deps.checkCapture(grant), deps.focus),
    /** The window in front, when it may be worked on. */
    here(grant: SkybergaGrant): SurfaceIdentity | null {
      const admitted = deps.checkCapture(grant)

      return admitted.kind === 'allowed' ? admitted.surface : null
    },
    async appears(step: WorkStep, grant: SkybergaGrant, signal: AbortSignal) {
      const { selector } = step

      if (!selector) {
        await pauseFor(APPEAR.pollMs * 2, signal)

        return !signal.aborted
      }
      const wanted = plain(namesOf(step).at(-1)!)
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

      if (now.kind !== 'allowed' || !sameSurface(now.surface, sight.window)) return null

      deps.seen?.(state)

      return readBack.holding(sight, grant, signal)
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
