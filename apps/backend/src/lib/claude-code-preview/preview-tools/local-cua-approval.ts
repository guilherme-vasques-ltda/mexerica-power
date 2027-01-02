// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Computer Use asks before it controls each app. The question becomes its own
// approval card that parks the turn like any other decision, so the answer
// resumes the turn on the decider's stream. OpenAB knows this wait kind as
// `authorization-rule`.
import { randomUUID } from 'node:crypto'

import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { getLocalActiveAgentRun, runChannels } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { toolError } from '@/lib/mcp/protocol'
import { browserCard } from '@/mexerica/browser-actions/tool'
import { cardTitleFor } from '@/mexerica/computer-access/card-title'
import { nativeCuaApprovalSummary, safeCuaInput } from '@/mexerica/computer-use/native-cua'
import { skybergaEnabled } from '@/mexerica/skyberga/legacy'
import {
  NOT_IN_SKYBERGA,
  USE_SKYBERGA,
  skybergaAnswer,
  skybergaChatSession,
} from '@/mexerica/skyberga/session-permission'

import { previewToolCall, registerPreviewWait } from '../decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '../openab-permission-bridge'
import { askableInOwnerBotChat } from '../owner-bot-chat'
import { publishPreviewFrame } from '../run-frame-bridge'
import { runtimeProvider } from '../runtime-provider'
import {
  alwaysAskDeniedText,
  isAlwaysAskTool,
  unattendedDeniedText,
} from '../unattended-permission'

import { awaitDecisionOnce } from './decision-wait'

import type { PreviewToolCall } from '../decision-waiter'
import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { OpenAbProvider } from '../runtime-provider'
import type { CardTitle } from '@/mexerica/computer-access/card-title'
import type { NativeCuaApprovalSummary } from '@/mexerica/computer-use/native-cua'

export type AppApprovalDeps = {
  bypass: typeof getSessionBypass
  publish: typeof publishPreviewFrame
  register: typeof registerPreviewWait
  await: typeof awaitDecisionOnce
  timeoutMs: number
  ownerBotChat: (ctx: PreviewToolContext) => Promise<boolean>
  skyberga?: typeof skybergaAnswer
  skybergaChat?: typeof skybergaChatSession
}

/** The channels the conversation's running turn answers. */
export async function turnChannels(ctx: PreviewToolContext): Promise<string[]> {
  const userId = ctx.conversationOwnerUserId ?? ctx.userId
  const run =
    getLocalActiveAgentRun(userId, ctx.sessionId) ??
    (await getActiveAgentRunForSession(userId, ctx.sessionId))

  return run ? runChannels({ userId, sessionId: ctx.sessionId, streamId: run.streamId }) : []
}

const defaultDeps: AppApprovalDeps = {
  bypass: (...args) => getSessionBypass(...args),
  publish: publishPreviewFrame,
  register: registerPreviewWait,
  await: awaitDecisionOnce,
  timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
  skyberga: skybergaAnswer,
  skybergaChat: skybergaChatSession,
  ownerBotChat: async (ctx) =>
    askableInOwnerBotChat({
      ...ctx,
      conversationId: ctx.sessionId,
      run: { channelIds: await turnChannels(ctx) },
    }),
}

/** A card of its own, and the wait that parks the turn until someone answers it. */
function approvalCard(ctx: PreviewToolContext, deps: AppApprovalDeps, toolName: string) {
  const toolCallId = `nuphos-${randomUUID()}`
  const publish = (frame: Record<string, unknown>) =>
    deps.publish(ctx, { toolCallId, ...frame }).catch(() => {})

  // Mexerica: the wait says what it asks, so a live call can ask it aloud.
  const ask = async (
    summary?: NativeCuaApprovalSummary,
    toolCall?: PreviewToolCall,
  ): Promise<boolean> => {
    await deps.register({
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      waitId: toolCallId,
      kind: 'authorization-rule',
      approvalCard: { toolName, chatClosable: true },
      timeoutMs: deps.timeoutMs,
      ...(toolCall ? { toolCall } : {}),
      ...(summary ? { nativeCuaSummary: summary } : {}),
    })
    await publish({
      type: 'tool-approval-request',
      approvalId: toolCallId,
      explainable: true,
      ...(summary ? { hasNativeCuaSummary: true } : {}),
    })
    const outcome = await deps.await({
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      waitId: toolCallId,
      kind: 'authorization-rule',
      timeoutMs: deps.timeoutMs,
    })
    const approved =
      outcome.status === 'decided' && outcome.decision.payload.decision === 'approved'

    await publish(
      approved
        ? { type: 'tool-output-available', output: { approved } }
        : {
            type: 'tool-output-error',
            errorText: outcome.status === 'unanswered' ? outcome.cardText : 'Not approved',
          },
    )

    return approved
  }

  return { publish, ask }
}

const fullAccess = (ctx: PreviewToolContext, deps: AppApprovalDeps) =>
  deps.bypass(ctx.sessionId, ctx.conversationOwnerUserId ?? ctx.userId)

export async function approveAppForComputerUse(
  ctx: PreviewToolContext,
  request: { message: string; meta: Record<string, unknown> },
  deps: AppApprovalDeps = defaultDeps,
): Promise<boolean> {
  // Its own card: one call can ask for several apps, and each answer resumes the turn.
  const card = approvalCard(ctx, deps, 'local_cua')

  await card.publish({
    type: 'tool-input-available',
    toolName: 'local_cua',
    // `title` is what the card shows as its heading.
    input: skybergaEnabled()
      ? { title: await cardTitleFor(ctx.userId, 'screen') }
      : { title: request.message, app: request.meta.tool_params },
  })
  if (await fullAccess(ctx, deps)) {
    // The transcript keeps what the agent was allowed to control without asking.
    await card.publish({
      type: 'authorization-decision',
      decision: 'allow',
      layer: 'bypass',
      reason: 'Full Access is enabled for this conversation.',
    })
    await card.publish({ type: 'tool-output-available', output: { approved: true } })

    return true
  }

  // Skyberga's own chat shows no card, and its own steps already reach every app.
  if (await deps.skybergaChat?.(ctx.sessionId)) {
    await card.publish({ type: 'tool-output-error', errorText: NOT_IN_SKYBERGA })

    return false
  }

  return card.ask(undefined, { title: request.message })
}

// Claude Code asks before each `nuphos-tools` call, and Antigravity before each call
// through its dispatcher, so the permission bridge decides those. Any other runtime,
// Codex in its full-access mode included, runs a call as soon as its agent makes it.
const RUNTIMES_THAT_ASK = new Set<OpenAbProvider>(['claude-code', 'antigravity'])
// What the agent is told; the person's card is worded in their language.
const APPROVAL_TITLES: Partial<Record<string, string>> = {
  local_cua: 'Screen control',
  local_browser: 'Browser control',
  meeting_join: 'Joining a meeting',
  otto_publish_now: 'Publishing a post',
  otto_schedule: 'Scheduling a post',
}
const CARD_TITLES: Partial<Record<string, CardTitle>> = {
  local_cua: 'screen',
  local_browser: 'browser',
  meeting_join: 'meeting',
}
// Mexerica: the person approves a post only seeing all of it, where it goes and when (MEP-1289).
const SHOWN_IN_FULL = new Set([
  'otto_publish_now',
  'otto_schedule',
  // My tasks on a computer other people can use: what is created or changed.
  'personal_tasks_list',
  'personal_task_create',
  'personal_task_update',
])

/** Why this call may not run, or undefined once it may: the bridge's rules, decided here. */
async function refusal(
  ctx: PreviewToolContext,
  name: string,
  args: Record<string, unknown>,
  deps: AppApprovalDeps,
  /** The person asked to decide it: Full Access does not skip this card. */
  chosen = false,
): Promise<string | undefined> {
  if (name === 'local_cua' && args.tool === 'chrome_stop') return undefined
  const alwaysAsk = chosen || isAlwaysAskTool(name)

  if (!alwaysAsk && (await fullAccess(ctx, deps))) return undefined
  const skyberga = alwaysAsk ? null : await deps.skyberga?.(ctx, { name, input: args })

  if (skyberga) return skyberga === 'allow' ? undefined : USE_SKYBERGA
  if (await deps.skybergaChat?.(ctx.sessionId)) return NOT_IN_SKYBERGA
  const title = APPROVAL_TITLES[name] ?? 'This action'
  const visibleArgs = name === 'local_browser' ? browserCard(args) : args
  const shown = name === 'local_cua' ? safeCuaInput(args) : visibleArgs

  // Nobody is there to answer an automatic turn's card, except in the owner's own Bot chat.
  if (ctx.turnOrigin === 'trigger' && !(await deps.ownerBotChat(ctx)))
    return alwaysAsk ? alwaysAskDeniedText(title) : unattendedDeniedText(title)
  const card = approvalCard(ctx, deps, name)

  await card.publish({
    type: 'tool-input-available',
    toolName: name,
    input:
      skybergaEnabled() && shown === visibleArgs && !SHOWN_IN_FULL.has(name)
        ? {
            ...(name === 'local_browser' ? visibleArgs : {}),
            title: await cardTitleFor(ctx.userId, CARD_TITLES[name] ?? 'action'),
          }
        : shown,
  })

  const summary = name === 'local_cua' ? nativeCuaApprovalSummary(args) : undefined

  return (await card.ask(summary, previewToolCall(name, shown)))
    ? undefined
    : `Not run: ${title} was not approved.`
}

/** Asks on the approval card before one call; undefined once it may run. For tools that approve themselves. */
export const askBeforeRunning = (
  ctx: PreviewToolContext,
  name: string,
  args: Record<string, unknown>,
  { chosen = false, deps = defaultDeps }: { chosen?: boolean; deps?: AppApprovalDeps } = {},
) => refusal(ctx, name, args, deps, chosen)

/**
 * `module` with the tools in `names` approved before they run, on a runtime that does not
 * ask about them itself: Full Access runs them, an automatic turn is refused, and anyone
 * else is asked on a card.
 */
export function approvedFirst(
  module: PreviewToolModule,
  names: readonly string[],
  deps: AppApprovalDeps = defaultDeps,
): PreviewToolModule {
  return {
    definitions: module.definitions,
    handlers: (ctx) => {
      const handlers = module.handlers(ctx)

      if (RUNTIMES_THAT_ASK.has(runtimeProvider(ctx.agentRuntime))) return handlers

      return {
        ...handlers,
        ...Object.fromEntries(
          Object.entries(handlers)
            .filter(([name]) => names.includes(name))
            .map(([name, handler]) => [
              name,
              async (args: Record<string, unknown>) => {
                const refused = await refusal(ctx, name, args, deps)

                return refused ? toolError(refused) : handler(args)
              },
            ]),
        ),
      }
    },
  }
}
