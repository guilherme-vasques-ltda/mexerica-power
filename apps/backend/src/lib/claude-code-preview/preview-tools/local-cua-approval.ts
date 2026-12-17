// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Computer Use asks before it controls each app. The question becomes its own
// approval card that parks the turn like any other decision, so the answer
// resumes the turn on the decider's stream. OpenAB knows this wait kind as
// `authorization-rule`.
import { randomUUID } from 'node:crypto'

import { skybergaEnabled } from '@/mexerica/skyberga/legacy'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { getLocalActiveAgentRun, runChannels } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { nativeCuaApprovalSummary, safeCuaInput } from '@/mexerica/computer-use/native-cua'
import { toolError } from '@/lib/mcp/protocol'
import {
  hasActiveWriteDoubtForTool,
  settleWriteDoubtsForSecondaryApproval,
} from '@/mexerica/turn-guards/write-doubt-permission'

import { registerPreviewWait } from '../decision-waiter'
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

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { NativeCuaApprovalSummary } from '@/mexerica/computer-use/native-cua'
import type { OpenAbProvider } from '../runtime-provider'

export type AppApprovalDeps = {
  bypass: typeof getSessionBypass
  publish: typeof publishPreviewFrame
  register: typeof registerPreviewWait
  await: typeof awaitDecisionOnce
  timeoutMs: number
  ownerBotChat: (ctx: PreviewToolContext) => Promise<boolean>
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

  const ask = async (summary?: NativeCuaApprovalSummary): Promise<boolean> => {
    await deps.register({
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      waitId: toolCallId,
      kind: 'authorization-rule',
      approvalCard: { toolName, chatClosable: true },
      timeoutMs: deps.timeoutMs,
      ...(summary ? { nativeCuaSummary: summary } : {}),
    })
    await publish({
      type: 'tool-approval-request',
      approvalId: toolCallId,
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
    const decidedRejected =
      outcome.status === 'decided' &&
      outcome.decision.payload.decision !== 'approved' &&
      (outcome.decision.payload as { reason?: string }).reason === undefined

    await publish(
      approved
        ? { type: 'tool-output-available', output: { approved } }
        : {
            type: 'tool-output-error',
            errorText: outcome.status === 'unanswered' ? outcome.cardText : 'Not approved',
          },
    )
    if (approved)
      await settleWriteDoubtsForSecondaryApproval(
        ctx.teamId,
        ctx.sessionId,
        toolName,
        'redone_by_user',
        ctx.userId,
      )
    else if (decidedRejected)
      await settleWriteDoubtsForSecondaryApproval(
        ctx.teamId,
        ctx.sessionId,
        toolName,
        'rejected_by_user',
        ctx.userId,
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
      ? { title: 'Screen control' }
      : { title: request.message, app: request.meta.tool_params },
  })
  const doubted = await hasActiveWriteDoubtForTool(ctx.teamId, ctx.sessionId, 'local_cua')

  if (!doubted && (await fullAccess(ctx, deps))) {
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

  return card.ask()
}

// Claude Code and Codex ask before each `nuphos-tools` call, and Antigravity before each
// call through its dispatcher, so the permission bridge decides those. Any other runtime
// runs a call as soon as its agent makes it.
const RUNTIMES_THAT_ASK = new Set<OpenAbProvider>(['claude-code', 'codex', 'antigravity'])
const APPROVAL_TITLES: Partial<Record<string, string>> = {
  local_cua: 'Screen control',
  local_browser: 'Browser control',
  meeting_join: 'Joining a meeting',
}

/** Why this call may not run, or undefined once it may: the bridge's rules, decided here. */
async function refusal(
  ctx: PreviewToolContext,
  name: string,
  args: Record<string, unknown>,
  deps: AppApprovalDeps,
): Promise<string | undefined> {
  if (name === 'local_cua' && args.tool === 'chrome_stop') return undefined
  const alwaysAsk = isAlwaysAskTool(name)
  const doubted = await hasActiveWriteDoubtForTool(ctx.teamId, ctx.sessionId, name)

  if (!alwaysAsk && !doubted && (await fullAccess(ctx, deps))) return undefined
  const title = APPROVAL_TITLES[name] ?? 'This action'
  const shown = name === 'local_cua' ? safeCuaInput(args) : args

  // Nobody is there to answer an automatic turn's card, except in the owner's own Bot chat.
  if (ctx.turnOrigin === 'trigger' && !(await deps.ownerBotChat(ctx)))
    return alwaysAsk ? alwaysAskDeniedText(title) : unattendedDeniedText(title)
  const card = approvalCard(ctx, deps, name)

  await card.publish({
    type: 'tool-input-available',
    toolName: name,
    input: skybergaEnabled() && shown === args ? { title } : shown,
  })

  const summary = name === 'local_cua' ? nativeCuaApprovalSummary(args) : undefined

  return (await card.ask(summary)) ? undefined : `Not run: ${title} was not approved.`
}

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
