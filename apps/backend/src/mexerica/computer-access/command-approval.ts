/* eslint max-lines: ["error", 305] -- Every reason a command may not run is decided in one place. */
// Commands that reach a computer through a Mexerica tool (local_exec, the dock terminal,
// file transfers) skip the agent's own shell, so its permission rules never see them.
// An agent that asks before each tool call is answered by the permission bridge; for
// the others the tool asks here: Full Access lets the call through (a destructive one is
// still asked, see command-guard), Auto Mode parks it on the chat card. An agent whose own
// shell the runtime denies (OpenCode, for API-model Bots) is asked every time, so a tool
// cannot hand back the shell its runtime took away.
import { randomUUID } from 'node:crypto'

import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentMessages } from '@/lib/agent/db/shared'
import { activeRunForSession, runChannels } from '@/lib/agent/run-admission'
import { pickDevice } from '@/lib/agent/tools-skilled/local-tools'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { wokenInOwnerBotChat } from '@/lib/claude-code-preview/owner-bot-chat'
import { inDelegatedTask } from '@/mexerica/command-guard/delegated'
import {
  SHOWN_COMMAND_CHARS,
  TOO_LONG,
  guardToolCall,
  recordGuardBlock,
} from '@/mexerica/command-guard/guard'
import {
  cleanJustification,
  commandReflection,
  tryCommandReflection,
} from '@/mexerica/command-guard/reflection'

import { commandInSkybergaChat, skybergaChatSession } from '@/mexerica/skyberga/session-permission'

import { askChatCardOutcome, defaultAccessCardDeps } from './access-card'
import { askedUnanswered, keepUnanswered } from './unanswered-commands'

import type { LocalExecDevice } from '@/lib/agent/tools-skilled/local-tools'
import type { Outward } from '@/mexerica/command-guard/outward'
import type { ReflectionAttempt, ReflectionTurn } from '@/mexerica/command-guard/reflection'

/** Agents that send a permission request for each Mexerica tool call. Any other, or none known, is asked here. */
const ASKS_PER_TOOL_CALL: ReadonlySet<string> = new Set(['claude-code', 'antigravity'])

/** Agents whose own shell the runtime denies (MEP-497). */
const SHELL_DENIED: ReadonlySet<string> = new Set(['opencode'])

export type CommandApproval = (
  device: LocalExecDevice,
  action: string,
  justification?: string,
  protectedCard?: boolean,
  /** A destructive command: asked for even with Full Access. */
  catastrophic?: boolean,
  reflect?: ReflectionAttempt,
  /** Sends work out or opens a secret: asked for in a delegated Task even with Full Access. */
  outward?: Outward,
) => Promise<string | null>

export type CommandApprovalDeps = {
  bypass: (conversationId: string, userId: string) => Promise<boolean>
  ask: typeof askChatCardOutcome
  reflect?: typeof commandReflection
  delegated?: typeof inDelegatedTask
  skybergaChat?: typeof skybergaChatSession
  /**
   * When the running turn answers its owner's own chat with this Bot: null otherwise, and
   * the schedule's name when a scheduled Trigger's post in that chat woke it.
   */
  ownerBotChat: (conversationId: string, ownerUserId: string) => Promise<OwnerBotChat | null>
}

export type OwnerBotChat = { schedule?: string }

/** The Trigger whose post in the chat is the latest one not written by the Bot, if it is one. */
async function wakingSchedule(chatId: string, botId: string, ownerUserId: string) {
  const recent = await agentMessages()
    .find(
      { sessionId: chatId, userId: ownerUserId },
      { projection: { metadata: 1 }, sort: { index: -1 }, limit: 20 },
    )
    .toArray()
  const sender = recent.map((post) => post.metadata?.sender).find((by) => by && by.id !== botId)

  return sender?.id?.startsWith(TRIGGER_SENDER_PREFIX)
    ? scheduleLabel(sender.displayName ?? '') || 'a schedule'
    : undefined
}

/** The longest schedule name a card shows. */
export const SCHEDULE_LABEL_CHARS = 40

/** A schedule's name as one plain line: it cannot pose as the card's own words. */
export function scheduleLabel(name: string): string {
  const plain = name.replace(/[\s"“”'‘’`]+/gu, ' ').trim()

  return plain.length > SCHEDULE_LABEL_CHARS
    ? `${plain.slice(0, SCHEDULE_LABEL_CHARS).trimEnd()}…`
    : plain
}

/** A turn a channel woke can be asked only where its owner alone talks to the Bot. */
export async function runInOwnerBotChat(
  conversationId: string,
  ownerUserId: string,
  isOwnerBotChat: typeof wokenInOwnerBotChat = wokenInOwnerBotChat,
  schedule: typeof wakingSchedule = wakingSchedule,
): Promise<OwnerBotChat | null> {
  const run = await activeRunForSession(ownerUserId, conversationId)
  const channelIds = run
    ? await runChannels({ userId: ownerUserId, sessionId: conversationId, streamId: run.streamId })
    : []

  for (const chatId of channelIds) {
    if (
      !(await isOwnerBotChat({ channelIds: [chatId], agentSessionId: conversationId, ownerUserId }))
    )
      continue
    const name = await schedule(chatId, conversationId, ownerUserId)

    return name ? { schedule: name } : {}
  }

  return null
}

export const defaultCommandApprovalDeps: CommandApprovalDeps = {
  bypass: getSessionBypass,
  reflect: commandReflection,
  delegated: inDelegatedTask,
  skybergaChat: skybergaChatSession,
  ask: (ctx, card) =>
    askChatCardOutcome(ctx, card, { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS }),
  ownerBotChat: (conversationId, ownerUserId) => runInOwnerBotChat(conversationId, ownerUserId),
}

/** The card answers before the MCP client's 60 s request timeout. */
export const COMMAND_CARD_WAIT_MS = 45_000

export { SHOWN_COMMAND_CHARS, TOO_LONG }
export { UNANSWERED_KEPT, unansweredCount } from './unanswered-commands'

export const NOT_APPROVED = 'Not run: the command was not approved in the conversation.'
export const NOT_ANSWERED = `Not run: the approval did not arrive in time (${String(COMMAND_CARD_WAIT_MS / 1000)} s). The card remains open for a late reply. Tell the person they can still answer it, and do not ask again in this turn.`
export const NOT_ANSWERED_UNATTENDED = `Not run: nobody approved the command in time (${String(COMMAND_CARD_WAIT_MS / 1000)} s). Do not ask for it again in this turn: tell the person they can still answer the card in the chat.`

export const UNATTENDED_REFUSAL =
  'Not run: commands on a computer need approval in the conversation, and nobody is here to give it in this automatic turn.'

/**
 * The tools' own approval, or undefined when the agent already asks for every tool call.
 * Resolves null when the call may run, else the refusal the agent is told.
 */
export function commandApproval(
  turn: ReflectionTurn,
  agentRuntime: string | undefined,
  deps: CommandApprovalDeps = defaultCommandApprovalDeps,
): CommandApproval | undefined {
  if (agentRuntime && ASKS_PER_TOOL_CALL.has(agentRuntime)) return undefined
  const alwaysAsk = agentRuntime !== undefined && SHELL_DENIED.has(agentRuntime)
  const turnKey = turn.turnKey ?? randomUUID()

  return async (device, action, justification, protectedCard, catastrophic, reflect, outward) => {
    const owner = turn.conversationOwnerUserId ?? turn.userId
    // Unknown counts as delegated: the worst it costs is one card.
    const asksOutward =
      outward !== undefined &&
      turn.human !== true &&
      ((await deps.delegated?.(turn.sessionId).catch(() => true)) ?? false)

    if (asksOutward && !catastrophic && outward.advice) return outward.advice
    const bypass =
      !alwaysAsk &&
      !catastrophic &&
      !asksOutward &&
      (await deps.bypass(turn.sessionId, owner).catch(() => false))

    if (bypass && !reflect) return null
    const ownChat = await deps.skybergaChat?.(turn.sessionId)

    const held = protectedCard || catastrophic || reflect || asksOutward

    if (ownChat) return commandInSkybergaChat(ownChat, turn.human === true && !held)
    if (action.length > SHOWN_COMMAND_CHARS) return TOO_LONG(action.length)
    if (bypass && reflect?.canRetry) {
      const result = await tryCommandReflection(
        turn,
        device,
        action,
        justification,
        reflect,
        deps.reflect,
      )

      if (result !== undefined) return result
    }
    // An automatic turn is asked only in its owner's Bot chat, and the card is the owner's
    // to answer; anywhere else nobody can answer it, so it is refused at once.
    const attended = turn.origin === 'user'

    const chat = attended ? null : await deps.ownerBotChat(turn.sessionId, owner).catch(() => null)

    if (!attended && !chat) return UNATTENDED_REFUSAL
    const repeatKey = `${turn.sessionId}:${turnKey}:${device.deviceId}:${action}`

    if (askedUnanswered(repeatKey)) return attended ? NOT_ANSWERED : NOT_ANSWERED_UNATTENDED
    const actor = attended ? turn.userId : owner
    const from = chat?.schedule ? `Scheduled by "${chat.schedule}", not a message from you. ` : ''
    const why = cleanJustification(justification)
    const reasonSuffix = why ? ` — ${why}` : ''
    const outcome = await deps
      .ask(
        {
          userId: actor,
          sessionId: turn.sessionId,
          ...(turn.conversationOwnerUserId
            ? { conversationOwnerUserId: turn.conversationOwnerUserId }
            : {}),
        },
        {
          toolName: 'local_exec',
          line: `${from}Allow on ${device.label}: ${action}${reasonSuffix}`,
          deviceId: device.deviceId,
          access: 'command',
          ...(protectedCard && { protectedCard }),
        },
      )
      .catch(() => 'rejected' as const)

    if (outcome === 'approved') return null
    if (outcome !== 'unanswered') return NOT_APPROVED
    keepUnanswered(repeatKey)

    return attended ? NOT_ANSWERED : NOT_ANSWERED_UNATTENDED
  }
}

type Input = Record<string, unknown>
type Tool = { execute: (input: Input, options: unknown) => Promise<unknown> }

const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** What each tool that acts on a computer is about to do there, or null when it only reads its own state. */
const ACTIONS: Record<string, (input: Input) => string | null> = {
  local_exec: (input) => text(input.command),
  local_terminal: (input) => (input.action === 'write' ? text(input.data) : null),
  local_upload: (input) => `upload ${text(input.path)}`,
  local_download: (input) => `save a file to ${text(input.path)}`,
  vault_get: (input) => `open the Vault item ${text(input.owner)}/${text(input.item)}`,
}

/** The tools with the approval in front of each call that acts on a computer. */
export function gateComputerTools(
  tools: Record<string, unknown>,
  devicesOf: (name: string) => LocalExecDevice[],
  approve: CommandApproval | undefined,
): Record<string, unknown> {
  if (!approve) return tools

  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const describe = ACTIONS[name]

      if (!describe || !tool) return [name, tool]
      const inner = tool as Tool
      const devices = devicesOf(name)

      return [
        name,
        {
          ...inner,
          execute: async (input: Input, options: unknown) => {
            const guard = guardToolCall(name, input)

            recordGuardBlock(guard, 'computer_tool')
            if (guard.refusal) return { error: guard.refusal }
            const action = describe(input)
            const device = devices.find(
              (candidate) =>
                candidate.deviceId === pickDevice(devices, text(input.device) || undefined),
            )

            if (action === null || !device) return inner.execute(input, options)
            const justification = name === 'local_exec' ? text(input.justification) : undefined
            const reflection: ReflectionAttempt | undefined = guard.risk
              ? { canRetry: name === 'local_exec', submitted: text(input.reviewReceipt) }
              : undefined
            const refusal = await approve(
              device,
              action,
              justification,
              name === 'vault_get',
              guard.catastrophic,
              reflection,
              guard.outward,
            )

            const reviewReceipt = reflection?.offered

            if (refusal) return { error: refusal, ...(reviewReceipt && { reviewReceipt }) }

            return inner.execute(input, options)
          },
        },
      ]
    }),
  )
}
