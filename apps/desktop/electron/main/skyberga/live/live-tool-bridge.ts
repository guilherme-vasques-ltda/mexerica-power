// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import {
  isActionIntent,
  isExecutionMode,
  routeLiveToolV15,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import type {
  ActionIntent,
  ActionResult,
  LiveSnapshot,
  LiveToolRouteV15,
  OverlayTarget,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import { sameGrant } from '../../mexerica/skyberga/safety-gate.ts'
import { checkStepExpectation, evaluateGoalLocal } from '../../mexerica/skyberga/verify.ts'
import type { VerificationEvidence } from '../../mexerica/skyberga/verify.ts'
import type { LiveDirectStep } from '../../mexerica/skyberga/live-actions.ts'
import { directLine } from './live-step-copy.ts'
import type { DrawShape } from './live-draw.ts'
import type { LiveDoing, LiveStepLine } from './live-step-copy.ts'
import { readCall, readTool } from './live-tools-schema.ts'
import type { LiveStep } from './live-tools-schema.ts'
import { ASK_BOT, refused, toolDone } from './live-transport.ts'
import type { ToolCall, ToolOutcome } from './live-transport.ts'

type Context = {
  grant: SkybergaGrant
  allowAct: boolean
  /** Act or Background with this computer's "Open and use apps" switch off: Live only sees. */
  appsOff?: boolean
  /** The window in front, or null when there is none it may see. */
  target: OverlayTarget | null
}
type Options = {
  context: (grant: SkybergaGrant) => Context | null
  /** Steps with no located control (keys, window scroll, apps, web address) run in main. */
  direct?: (step: LiveDirectStep, grant: SkybergaGrant, signal: AbortSignal) => Promise<ToolOutcome>
  submit: (intent: ActionIntent, turnId: string) => Promise<ToolOutcome>
  /** Hands what the person said to the Bot. Without it that tool is refused. */
  askBot?: (grant: SkybergaGrant, signal: AbortSignal) => Promise<ToolOutcome>
  /** The Bot is doing steps on this computer. */
  botWorking?: () => boolean
  /** Live answered what was said by acting. */
  acted?: () => void
  /** Optional read-only evidence reader so Live `check` reuses Phase 4 verification rules. */
  verifyCheck?: (
    selector: { role: string; redactedLabel: string },
    grant: SkybergaGrant,
    signal: AbortSignal,
  ) => Promise<VerificationEvidence | null>
  /** The panel's step line: what the tool is doing, then how it ended. */
  step?: (grant: SkybergaGrant, line: LiveStepLine) => void
  /** Draws an arrow and the short note at the control a `show` just highlighted. */
  point?: (grant: SkybergaGrant, note: string, turnId: string) => Promise<boolean>
  /** Free drawing over the window in front, through the ink gate. False when nothing was drawn. */
  sketch?: (grant: SkybergaGrant, shapes: readonly DrawShape[], turnId: string) => Promise<boolean>
}

function doingOf(tool: ToolCall['tool'], step: LiveStep | null, note: string | null): LiveDoing {
  if (step?.action === 'click') return step.args.button === 'right' ? 'right_click' : 'click'
  if (step?.action === 'type_text') return 'type'
  if (step?.action === 'scroll') return 'scroll'
  if (tool === 'show') return note ? 'point' : 'show'

  return tool === 'check' ? 'check' : 'find'
}

/** Opening an app or a site works with no window in front. */
const opens = (step: LiveDirectStep | null) =>
  step?.action === 'open_app' || step?.action === 'switch_app' || step?.action === 'open_url'

/** What a finished action tells the model: done, or the closest plain reason it was not. */
export function actionOutcome(
  result: Pick<ActionResult, 'status'> & { error?: unknown; uncertainExecution?: boolean },
): ToolOutcome {
  if (result.status === 'completed') return toolDone
  switch (result.error) {
    case 'approval_expired':
      return refused('approval_expired')
    case 'cancelled':
    case 'approval_invalid':
      return refused('cancelled')
    case 'busy_human':
      // Part of it may be on the screen already, so it must look before it tries again.
      return refused(result.uncertainExecution ? 'failed' : 'person_busy')
    case 'policy_denied':
    case 'forbidden_surface':
    case 'secure_input':
      return refused('protected_app')
    // Without a chosen control nothing was sent, so the model may try another way.
    case 'target_changed':
    case 'consent_required':
    case 'budget_exhausted':
    case 'cloud_unavailable':
    case 'byok_unavailable':
      return refused('target_changed')
    case 'verification_failed':
      return refused('unconfirmed')
    case 'tap_lost':
    case 'stale_generation':
      return refused('live_paused')
    default:
      return refused('failed')
  }
}

/** How far back a call sent again is told apart from a new one. */
const REMEMBERED_CALLS = 256

// The provider proposes a semantic selector. Main supplies the window, geometry and grant.
export function createLiveToolBridge(options: Options) {
  let stream: AbortSignal | undefined
  const seen = new Set<string>()

  const remember = (id: string) => {
    seen.add(id)
    if (seen.size > REMEMBERED_CALLS) seen.delete(seen.values().next().value!)
  }

  /** The Bot acts on this computer with the same permissions as Live, from any window or none. */
  async function askBot(grant: SkybergaGrant, call: ToolCall, signal: AbortSignal) {
    const fresh = options.context(grant)

    if (!fresh || !options.askBot || !sameGrant(fresh.grant, grant))
      return refused('screen_unavailable')
    if (fresh.appsOff) return refused('apps_off')
    if (!fresh.allowAct) return refused('actions_disabled')
    if (!isExecutionMode(fresh.grant.mode)) return refused('show_mode')
    remember(call.id)

    return options.askBot(grant, signal)
  }

  const run = async (
    snapshot: LiveSnapshot,
    grant: SkybergaGrant,
    call: ToolCall,
    signal: AbortSignal,
  ): Promise<ToolOutcome> => {
    if (stream !== signal) {
      stream = signal
      seen.clear()
    }
    const config = snapshot.config

    if (!config || signal.aborted) return refused('live_paused')
    if (seen.has(call.id)) return refused('already_handled')
    if (call.tool === ASK_BOT) return askBot(grant, call, signal)
    const parsed = readCall(call.tool, call.input)

    if (!parsed) return refused('invalid_request')
    const { selector, step, note, direct, shapes } = parsed
    const fresh = options.context(grant)

    if (!fresh || (!fresh.target && !opens(direct))) return refused('screen_unavailable')
    if (fresh.appsOff) return refused('apps_off')
    if (!readTool(call.tool)) {
      if (!fresh.allowAct) return refused('actions_disabled')
      if (fresh.grant.mode !== call.tool) return refused('show_mode')
      if (options.botWorking?.()) return refused('busy')
    }
    const inputRef = randomUUID()
    const route = routeLiveToolV15(
      snapshot,
      {
        sessionId: grant.sessionId,
        generation: grant.generation,
        provider: config.provider,
        credentialSource: config.credentialSource,
        requestId: call.id,
        tool: call.tool,
        inputRef,
      },
      {
        currentGrant: fresh.grant,
        streamGrant: grant,
        allowAct: fresh.allowAct,
        consent: true,
        capture: {
          systemForbidden: false,
          userForbidden: false,
          secureInput: false,
          tapActive: true,
        },
      },
    )

    if (!route) return refused('screen_unavailable')
    remember(call.id)
    if (!readTool(call.tool)) options.acted?.()
    if (direct) {
      if (!options.direct || !sameGrant(fresh.grant, grant)) return refused('screen_unavailable')
      options.step?.(grant, directLine(direct))

      return options.direct(direct, fresh.grant, signal)
    }
    if (shapes) {
      if (!options.sketch || !sameGrant(fresh.grant, grant)) return refused('screen_unavailable')
      options.step?.(grant, { kind: 'doing', doing: 'draw', label: '' })
      const drawn = await options.sketch(fresh.grant, shapes, inputRef).catch(() => false)

      return drawn ? toolDone : refused('screen_unavailable')
    }
    options.step?.(grant, {
      kind: 'doing',
      doing: doingOf(call.tool, step, note),
      label: selector.redactedLabel,
    })
    let outcome: ToolOutcome = refused('screen_unavailable')
    let used = false
    const bridge = {
      async submitToSessionController(routed: LiveToolRouteV15) {
        if (used || signal.aborted || routed.request.inputRef !== inputRef) return
        used = true
        const local = options.context(grant)
        const read = readTool(routed.request.tool)

        if (
          !local?.target ||
          !sameGrant(local.grant, grant) ||
          (read
            ? routed.policy !== 'read_only'
            : !local.allowAct ||
              local.grant.mode !== routed.request.tool ||
              routed.policy !== 'approval_required')
        )
          return
        if (routed.request.tool === 'check' && options.verifyCheck) {
          const evidence = await options
            .verifyCheck(selector, local.grant, signal)
            .catch(() => null)

          if (!evidence || signal.aborted) return
          const step = checkStepExpectation(evidence, {
            kind: 'tree_text',
            text: selector.redactedLabel,
          })
          const goal = evaluateGoalLocal(selector.redactedLabel, evidence, step.result)

          outcome = goal.verdict === 'complete' ? toolDone : refused('not_found')

          return
        }
        const intent = {
          grant: local.grant,
          requestId: randomUUID(),
          browser: null,
          action: step?.action ?? 'show',
          args: step?.args ?? {},
          target: { ...local.target, semantic: { ...local.target.semantic, ...selector } },
        }

        // Native writes run in SessionController, which asks first only at the fixed lock.
        if (isActionIntent(intent) && !signal.aborted)
          outcome = await options.submit(intent, inputRef)
        // The arrow goes where the session controller just highlighted, through the same gate.
        if (outcome.ok && note && options.point && !signal.aborted)
          await options.point(local.grant, note, inputRef).catch(() => false)
      },
    }

    await bridge.submitToSessionController(route)

    return outcome
  }

  return async (
    snapshot: LiveSnapshot,
    grant: SkybergaGrant,
    call: ToolCall,
    signal: AbortSignal,
  ): Promise<ToolOutcome> => {
    const outcome = await run(snapshot, grant, call, signal)

    // Handed over is not done, so the step line does not say it is.
    if (call.tool !== ASK_BOT || !outcome.ok)
      options.step?.(
        grant,
        outcome.ok ? { kind: 'done' } : { kind: 'failed', reason: outcome.reason },
      )

    return outcome
  }
}
