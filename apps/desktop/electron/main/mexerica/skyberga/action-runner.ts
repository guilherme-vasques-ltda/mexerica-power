// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 480] -- Reading, choosing and writing share the same freshness rules. */
import { clickEnds, previewLocked } from './preview-lock.ts'
import { aimAt } from './aim.ts'
import { isActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { ActionIntent, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { ChildProcess } from 'node:child_process'
import type { createAxResolver, AxQuery, AxSnapshot, AxTarget } from './ax-resolver.ts'
import type { ChromePageClick, HumanPageAsk } from './chrome-page-ask.ts'
import type { ControlIdentity } from './control-identity.ts'
import { describeAction } from './action-description.ts'
import { confirmReason } from './confirm-policy.ts'
import type { TextEffect } from './action-description.ts'
import { redactAxLabel } from './decision-client.ts'
import type { Observation, DriverResult, SessionDependencies } from './session-controller.ts'
import type { createBrowserSupervisor } from './browser-supervisor.ts'
import type { VisualConfirmation } from './overlay-host.ts'

import { AX_GEOMETRY_TTL_MS, isFreshGeometry } from './geometry.ts'
import { createMovesAlone } from './moves-alone.ts'
import { onlyCloses } from './notice-closes.ts'
import { showsPage } from './recipient.ts'
import { watchFor, windowTrace } from './step-evidence.ts'
import { isProbed } from './surface-probe.ts'
import { otherTab, sameTab, tabOf } from './step-tab.ts'
import { placeOf, stillThere } from './window-view.ts'

/** What is left for the executor to start and write. With less, the control is read again. */
const MIN_WRITE_MS = 150
const MAX_REREADS = 2

type Mutation = Exclude<ActionIntent, { action: 'show' | 'get_browser_state' }>
type DriverCall = {
  tool: 'click' | 'type_text' | 'scroll'
  args: Record<string, unknown>
}

export function atomicDriverCall(
  intent: Exclude<ActionIntent, { action: 'show' } | { browser: object }>,
  token: string,
): DriverCall | null {
  if (!token.startsWith(intent.target.snapshotId + ':')) return null
  const base = {
    session: intent.grant.sessionId,
    pid: intent.target.appPid,
    window_id: intent.target.windowId,
    element_token: token,
  }

  switch (intent.action) {
    case 'click':
      return { tool: intent.action, args: { ...base, button: intent.args.button } }
    case 'type_text':
      return { tool: intent.action, args: { ...base, text: intent.args.text, literal: true } }
    case 'scroll':
      return {
        tool: intent.action,
        args: { ...base, direction: intent.args.direction, amount: intent.args.amount },
      }
  }
}

type Prepared = {
  child: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill' | 'once'>
  eventTag?: number
  /** The tab in front when this was prepared, later than the reading of the control. */
  tab?: string
  write: (stillAllowed: () => boolean) => Promise<unknown>
  verify: (receipt: unknown, signal: AbortSignal) => Promise<DriverResult>
  discard: () => void
}
/** The window in front, with the helper's numbers for its tab when it has them. */
type Front = {
  windowId: number
  windowTitle?: string
  pages?: unknown
  startTime?: string
  stepTab?: string
}
type Options = {
  current: (grant: SkybergaGrant) => boolean
  admit: SessionDependencies['actionGate']
  review?: SessionDependencies['reviewAction']
  /** get_window_state from the direct cua-driver, with no pixels or AXValue requested. */
  snapshot: (
    intent: ActionIntent & { byPerson?: HumanPageAsk },
    signal: AbortSignal,
  ) => Promise<AxSnapshot | null>
  pageCurrent?: (grant: SkybergaGrant, byPerson: HumanPageAsk) => boolean
  pageClick?: (
    snapshot: AxSnapshot,
    token: string,
    signal: AbortSignal,
  ) => ChromePageClick | null | undefined | Promise<ChromePageClick | null | undefined>
  /** The window in front, never one of ours. Tells a step that opened another window. */
  front?: () => Front | null
  /** The same window from the helper already running, for the look right before the write. */
  look?: (signal: AbortSignal, target?: ActionIntent['target']) => Promise<Front | null>
  resolver: ReturnType<typeof createAxResolver>
  browser: ReturnType<typeof createBrowserSupervisor>
  /** Prepare locally. It cannot write the driver call before the supervisor and ticket permit it. */
  prepare: (
    intent: Exclude<ActionIntent, { action: 'show' }>,
    call: DriverCall,
    signal: AbortSignal,
    geometryExpiresAt: number,
    controlIdentity: ControlIdentity | undefined,
    draft?: Observation['draft'],
    drop?: AxTarget['target']['bounds'],
    held?: boolean,
  ) => Promise<Prepared | null>
  /** DOM refs stay inside the supervised executor and are resolved at dispatch. */
  prepareBrowserAction?: (
    intent: Extract<ActionIntent, { browser: object }>,
    signal: AbortSignal,
    geometryExpiresAt: number,
    controlIdentity: ControlIdentity | undefined,
  ) => Prepared | null
  /** Draws the pre-click mark. Null when the target could not be marked. */
  highlight: (
    intent: Mutation,
    signal: AbortSignal,
    geometryExpiresAt: number,
  ) => Promise<VisualConfirmation | null>
  monotonicNow?: () => number
  /** Whether sending, paying and deleting are left to the person here. */
  locked?: () => boolean
  /** Only the effect of typing can be described. The formatter never sees the text. */
  describeSensitiveAction?: (effect: TextEffect) => string | undefined
}

/** Ports for Wave B's controller and watchdog. The controller owns the only ticket and writes once. */
export function createActionRunner(options: Options) {
  const handles = new WeakMap<ActionIntent, AxTarget>()
  /** The window as it was read to choose the control, to compare with after the step. */
  const traces = new WeakMap<ActionIntent, AxSnapshot>()
  const pageOf = new WeakMap<ActionIntent, HumanPageAsk>()
  const alone = createMovesAlone()
  const preparedIn = new WeakMap<ActionIntent, string>()
  const now = options.monotonicNow ?? (() => performance.now())
  // The controller clones the accepted intent before issuing the ticket.
  const pending = new WeakMap<AbortSignal, { id: string; target: AxTarget }>()
  const key = (intent: ActionIntent) =>
    JSON.stringify([intent.grant.sessionId, intent.grant.generation, intent.requestId])
  const ready = (intent: ActionIntent, signal: AbortSignal) =>
    !signal.aborted &&
    options.current(intent.grant) &&
    options.admit(intent).kind === 'allowed' &&
    (!intent.browser || options.browser.beforeWrite(intent))
  const review = async (intent: ActionIntent, signal: AbortSignal, kind = 'allowed') => {
    if (!options.review || intent.browser || !isProbed(intent.grant.mode))
      return kind === 'allowed' && ready(intent, signal)
    if (signal.aborted || !options.current(intent.grant)) return false
    const gate = await options.review(intent, signal)

    return !signal.aborted && options.current(intent.grant) && gate.kind === kind
  }

  async function snapshot(intent: ActionIntent, signal: AbortSignal, byPerson?: HumanPageAsk) {
    if (!(await review(intent, signal))) return null
    const value = await options.snapshot(byPerson ? { ...intent, byPerson } : intent, signal)

    return (await review(intent, signal)) &&
      value?.pid === intent.target.appPid &&
      value.window_id === intent.target.windowId &&
      isFreshGeometry(value.observedAt + AX_GEOMETRY_TTL_MS, now())
      ? value
      : null
  }
  const observation = async (
    intent: ActionIntent,
    ax: AxTarget,
    state: AxSnapshot,
    signal: AbortSignal,
    byPerson?: HumanPageAsk,
  ): Promise<Observation | null> => {
    const updated = { ...intent, target: ax.target }

    if (!isActionIntent(updated) || !isFreshGeometry(ax.geometryExpiresAt, now())) return null
    const pageClick =
      intent.action === 'click' && intent.args.button === 'left' && !intent.args.to
        ? await options.pageClick?.(state, ax.token, signal)
        : undefined

    if (pageClick === null || signal.aborted || !isFreshGeometry(ax.geometryExpiresAt, now()))
      return null
    handles.set(updated, ax)
    traces.set(updated, state)
    if (byPerson) pageOf.set(updated, byPerson)
    alone.idle(state)
    const description = describeAction(updated, options.describeSensitiveAction)
    const redactedSummary = description ? redactAxLabel(description) || undefined : undefined

    return {
      intent: updated,
      ...(pageClick && { pageClick }),
      ...(byPerson && { pageStill: () => options.pageCurrent?.(intent.grant, byPerson) !== false }),
      identity: ax.identity,
      elementToken: ax.token,
      redactedSummary,
      place: () => placeOf(state),
      tab: () => preparedIn.get(updated) ?? state.tab,
      still: (signal, moved) => {
        const same = (front: Front | null | undefined) => {
          // This look answers beside the preparation's, never in its place. A new address alone
          // is the page's own doing, and the preparation already compared it.
          const tab = tabOf(front)
          const before = preparedIn.get(updated) ?? state.tab
          const another = !before || otherTab(before, tab)

          return stillThere(state, front) && !(another && moved?.(tab))
        }

        // In the background the window of the step may be covered by another one.
        const own = intent.grant.mode === 'background' ? intent.target : undefined

        return options.look ? options.look(signal, own).then(same) : same(options.front?.())
      },
      geometryExpiresAt: ax.geometryExpiresAt,
      leaves: (options.locked ?? previewLocked)() && clickEnds(intent, state, ax.token),
      aim:
        intent.action === 'click'
          ? aimAt(
              state,
              state.nodes.find(({ element_token: token }) => token === ax.token),
            )
          : null,
      lock:
        ax.lock ??
        (intent.action === 'click' ? ax.clickLock : null) ??
        ax.drop?.lock ??
        ax.drop?.clickLock ??
        confirmReason({ url: updated.browser?.url }),
    }
  }

  return {
    /** The window read with no action of ours since the reading before it. */
    seen: (state: AxSnapshot) => alone.idle(state),
    /** Something went out by another way, such as a key. */
    acted: () => alone.acted(),
    async resolve(
      intent: ActionIntent,
      signal: AbortSignal,
      byPerson?: HumanPageAsk,
    ): ReturnType<NonNullable<SessionDependencies['resolve']>> {
      const state = await snapshot(intent, signal, byPerson)

      if (!state) return null
      const query: AxQuery = {
        grant: intent.grant,
        requestId: intent.requestId,
        action: intent.action,
        floor:
          intent.action === 'show' || intent.action === 'get_browser_state' ? 'allow' : 'approval',
        role: intent.target.semantic.role,
        label: intent.target.semantic.redactedLabel,
      }
      const answer = await options.resolver.resolve(state, query, signal)

      if (!('target' in answer)) return answer
      if (intent.action === 'click' && intent.args.to) {
        const { role, redactedLabel: label } = intent.args.to
        const drop = await options.resolver.resolve(state, { ...query, role, label }, signal)

        if (!('target' in drop)) return drop
        answer.target = { ...answer.target, drop: drop.target }
      }
      if (
        !(await review(intent, signal)) ||
        (answer.risk === 'approval' &&
          (intent.action === 'show' || intent.action === 'get_browser_state'))
      )
        return null
      if (intent.action !== 'show' && intent.action !== 'get_browser_state') {
        pending.set(signal, { id: key(intent), target: answer.target })
      }

      let found = answer.target
      let latest = state

      // Choosing between similar controls can outlast the read it was based on.
      let reads = 0

      while (found.geometryExpiresAt - now() < MIN_WRITE_MS) {
        const again = reads++ < MAX_REREADS ? await snapshot(intent, signal, byPerson) : null
        const same = again && options.resolver.reobserve(again, found)

        if (!same || !(await review(intent, signal))) return null
        found = same
        latest = again
      }
      if (pending.has(signal)) pending.set(signal, { id: key(intent), target: found })

      return observation(intent, found, latest, signal, byPerson)
    },
    async observe(
      intent: ActionIntent,
      signal: AbortSignal,
      byPerson?: HumanPageAsk,
    ): Promise<Observation | null> {
      const initial = pending.get(signal)

      pending.delete(signal)
      if (!initial || initial.id !== key(intent)) return null
      const state = await snapshot(intent, signal, byPerson)
      const fresh = state && options.resolver.reobserve(state, initial.target)

      return fresh && (await review(intent, signal))
        ? observation(intent, fresh, state, signal, byPerson)
        : null
    },
    /**
     * After a click or a scroll the executor could not confirm: what changed in the window, or
     * null when nothing was seen to change. Typing is confirmed only by the field itself.
     */
    async confirm(
      { intent }: Observation,
      signal: AbortSignal,
    ): Promise<'content_changed' | 'window_changed' | null> {
      const before = traces.get(intent)

      if (!before || intent.browser || (intent.action !== 'click' && intent.action !== 'scroll'))
        return null

      const trace = windowTrace(before)
      const { role, redactedLabel } = intent.target.semantic
      const named = ({ nodes }: AxSnapshot) =>
        nodes.filter(
          (node) =>
            node.role === role &&
            [node.label, node.title, node.description].includes(redactedLabel),
        ).length
      let last: AxSnapshot | null = null

      const seen = await watchFor(async () => {
        const front = intent.grant.mode === 'act' ? options.front?.() : null

        if (front && front.windowId !== intent.target.windowId) return 'window_changed' as const
        const state = await snapshot(intent, signal, pageOf.get(intent)).catch(() => null)

        last = state ?? last

        if (!state || windowTrace(state) === trace || alone.only(before, state)) return null
        // On a page an advert taking its turn looks the same as one new text, unless what changed is
        // the very control that was pressed.
        const advert =
          showsPage(state) && alone.oneText(before, state) && named(before) === named(state)

        return advert ? null : ('content_changed' as const)
      }, signal)

      if (last) alone.idle(last)

      return seen
    },
    async markPageClick(observed: Observation, signal: AbortSignal) {
      const { intent, geometryExpiresAt } = observed
      const fresh = () =>
        isFreshGeometry(geometryExpiresAt, now()) && observed.pageStill?.() !== false

      if (intent.action !== 'click' || !fresh() || !(await review(intent, signal))) return null
      const marked = await options.highlight(intent, signal, geometryExpiresAt)

      return marked ? () => fresh() && marked() && ready(intent, signal) : null
    },
    async prepareDispatch(observed: Observation, signal: AbortSignal) {
      const { intent, elementToken, geometryExpiresAt } = observed
      const fresh = () => isFreshGeometry(geometryExpiresAt, now())

      if (intent.action === 'show' || !elementToken || !fresh()) return null
      if (options.review ? !(await review(intent, signal)) : !ready(intent, signal)) return null
      // The mark runs alongside the click. Only a mark that could not be drawn stops it.
      let marked = true
      let visual: VisualConfirmation | null = null
      const ax = handles.get(intent)

      if (intent.action !== 'get_browser_state') {
        if (ax?.token !== elementToken) return null
        void options.highlight(intent, signal, geometryExpiresAt).then(
          (receipt) => {
            visual = receipt
            marked = receipt !== null
          },
          () => {
            marked = false
          },
        )
        await new Promise((resolve) => setImmediate(resolve))
        if (!marked || !(await review(intent, signal)) || !fresh()) return null
      }
      let prepared: Prepared | null

      if (intent.browser) {
        if (!options.prepareBrowserAction) return null
        prepared = options.prepareBrowserAction(
          intent,
          signal,
          geometryExpiresAt,
          ax?.controlIdentity,
        )
      } else {
        const call = atomicDriverCall(intent, elementToken)

        if (!call) return null
        prepared = await options.prepare(
          intent,
          call,
          signal,
          geometryExpiresAt,
          ax?.controlIdentity,
          observed.draft,
          ax?.drop?.target.bounds,
          observed.held,
        )
      }
      const verifiedIntent =
        intent.action === 'browser_navigate'
          ? { ...intent, browser: { ...intent.browser, url: intent.args.url } }
          : intent

      if (!prepared) return null
      const readIn = traces.get(intent)?.tab

      // Nobody sees what is in front of a window behind: its tab has to be known to be the same.
      if (
        (intent.grant.mode === 'background' || observed.held) &&
        readIn &&
        !sameTab(readIn, prepared.tab)
      ) {
        prepared.discard()

        return null
      }
      if (prepared.tab) preparedIn.set(intent, prepared.tab)
      const canWrite = () => fresh() && marked && (!visual || visual())

      if (!canWrite()) {
        prepared.discard()

        return null
      }
      let sent = false
      const read = traces.get(intent)
      /** What is in front is not the sheet any more: that is the effect only when the button put it away. */
      const closing = async (receipt: unknown): Promise<DriverResult> => {
        if (intent.action !== 'click' || !read || !onlyCloses(read, observed.aim)) return 'unknown'
        const verified = await prepared.verify(receipt, signal)
        const closed = typeof verified === 'object' && verified.closed

        // Anything the person did meanwhile, or a protected input, answers in another way.
        return closed && (await review(intent, signal, 'policy_denied')) ? verified : 'unknown'
      }

      return {
        child: prepared.child,
        eventTag: prepared.eventTag,
        discard: prepared.discard,
        canWrite,
        async send(): Promise<DriverResult> {
          // A final local binding check is also done by the controller before consuming the ticket.
          if (sent || !ready(intent, signal) || !canWrite()) return 'not_dispatched'
          sent = true
          alone.acted()
          try {
            const receipt = await prepared.write(() => ready(intent, signal) && canWrite())

            if (!(await review(intent, signal)) && !(await review(verifiedIntent, signal)))
              return await closing(receipt)
            const verified = await prepared.verify(receipt, signal)

            return (await review(verifiedIntent, signal)) ? verified : await closing(receipt)
          } catch {
            return 'unknown'
          }
        },
      }
    },
  }
}
