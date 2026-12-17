// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pre-prompt assembly for a Claude Code runtime turn: memory provider, the
// composed system prompt, the history preamble for a fresh inner session, and
// any messages queued while no turn was running (they ride the first prompt).

import { wakeAfterTurn } from '@/lib/agent/channel-chat'
import {
  agentConversations,
  clearConversationPreviewLocalTools,
  clearConversationPreviewTurn,
  getConversationBySessionId,
  openConversationPromptSuggestion,
  setConversationPreviewContext,
} from '@/lib/agent/db'
import { turnLanguage } from '@/lib/agent/db/ancestor-user-texts'
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { isBot } from '@/lib/agent/db/read-state'
import {
  attributionHeader,
  parseMessageMetadata,
  renderAttributedMessage,
} from '@/lib/agent/message-metadata'
import { renderInjectedUserMessages } from '@/lib/agent/pending-messages'
import { nuphosToolsVersion } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { buildPreviewSystemPrompt, withPageContext } from '@/lib/claude-code-preview/preview-prompt'
import { previewCompactionSummary } from '@/lib/claude-code-preview/preview-transcript'
import { isDirectTaskTurn } from '@/lib/claude-code-preview/private-task'
import { runtimeAttachments } from '@/lib/claude-code-preview/runtime-attachments'
import { AppError } from '@/lib/errors'
import { personsOwnTurn } from '@/mexerica/turn-human'
import { loadBergaContinuity } from '@/mexerica/berga/history'
import { isBerga, isBergaSession } from '@/mexerica/berga/marker'
import { withoutQuestionIds } from '@/mexerica/berga/prompt'
import { resolveTurnReply, takenWithReply as reply } from '@/mexerica/chat-connect-reply'
import { brandForModel, brandServerText } from '@/mexerica/model-brand'
import { modelContextText } from '@/mexerica/model-context'
import { settleOwnerRequest, turnQueue, typedByOwner } from '@/mexerica/owner-typed'
import {
  EMPTY_PROMPT_CACHE_TIME,
  PromptCacheTimeReadError,
  resolvePromptCacheTime,
} from '@/mexerica/prompt-cache-time'
import { withReactionsContext } from '@/mexerica/reactions/turn-note'
import { resumedInputs, settleVoiceTurn } from '@/mexerica/voice/relay/voice-turn'

import { personalMemoryForTurn } from './chat-personal-memory'
import { resolvePreviewTurnMemory } from './chat-preview-memory'
import { responseLanguageLine } from './chat-system-messages'
import { traceAgentChatError } from './trace'
import { getUserMessageTexts } from './transcript'
import { turnInputMessages } from './turn-start-frame'

import type { PreviewTurnMemory } from './chat-preview-memory'
import type { PreviewChatTurnArgs } from './chat-preview-turn'
import type { AgentChatBody } from './types'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { PreviewSessionAccessOptions } from '@/lib/claude-code-preview/credentials-mcp'
import type { RuntimeAttachment } from '@/lib/claude-code-preview/runtime-attachments'
import type { UIMessage } from 'ai'

type ResumeReason = NonNullable<AgentChatBody['resumeReason']>

function userText(message: UIMessage): string {
  return [
    ...message.parts
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && Boolean(p.text))
      .map((p) => p.text),
    ...message.parts.map(modelContextText).filter((text) => text !== null),
  ].join('\n\n')
}

export function lastUserMessageText(messages: UIMessage[]): string {
  const message = messages.findLast((m) => m.role === 'user')

  return message ? renderAttributedMessage(message.id, userText(message), message.metadata) : ''
}

/**
 * The history a turn prompts from. A new turn answers the newest user message;
 * a retry of a failed turn ends on that attempt's stored reply, which must not
 * hide the message being retried.
 */
export function turnPromptMessages(
  messages: UIMessage[],
  resume: PreviewChatTurnArgs['resume'],
): UIMessage[] {
  if (resume) return messages

  return messages.slice(0, messages.findLastIndex((m) => m.role === 'user') + 1)
}

/**
 * Splits a turn into the user's own words, prompted last where the agent reads
 * a slash command, and everything Nuphos adds ahead of them. The current
 * message's header ends that lead, so only attachment links separate it from
 * its words. A resume replaces the turn's messages, as it is not a new request.
 */
export function turnPrompt(args: {
  resume: string | null
  inputs: UIMessage[]
  turnContext?: string
  /** Incremental client date/timezone update when the frozen prefix date changed (normal and resume turns). */
  clientTimeUpdate?: string
  carried: string
  /** The user's language, named on every turn: a running agent reads its system prompt only once. */
  language?: string
}): { lead: (history?: string | null) => string; text: string } {
  const final = args.resume === null ? args.inputs.at(-1) : undefined
  // Only a verified sender's words take the last block; an unattested message
  // stays fenced in the lead even when nothing was said after it.
  const last = parseMessageMetadata(final?.metadata)?.unattested ? undefined : final
  const turn =
    args.resume === null
      ? [
          args.turnContext,
          ...(last ? args.inputs.slice(0, -1) : args.inputs).map((m) => lastUserMessageText([m])),
        ]
      : []
  const header = last ? attributionHeader(last.id, last.metadata) : ''

  return {
    lead: (history) =>
      [
        history,
        ...turn,
        args.clientTimeUpdate,
        args.carried,
        args.language && responseLanguageLine(args.language),
        header,
      ]
        .filter(Boolean)
        .join('\n\n'),
    text: args.resume ?? (last ? userText(last) : ''),
  }
}

const RESUME_MESSAGE: Record<ResumeReason, string> = {
  'permission-decision':
    'The permission proposal you were waiting on has been decided in Nuphos. Read the ' +
    'decision from the proposal and carry on with the original task from there.',
  'approval-decision':
    'The command authorization you were waiting on has been decided in Nuphos. Carry ' +
    'on with the original task from that outcome.',
  'client-tool':
    'Nuphos Desktop has reported the local tool result. Carry on with the original task ' +
    'from there.',
}

const RESUME_FALLBACK =
  'Carry on with the task you were working on, from where the previous turn stopped.'

/**
 * A resume is not a new request: replaying the user's last message would make
 * the runtime redo work it has already done in this same native session.
 */
export function resumeMessage(resume: PreviewChatTurnArgs['resume']): string | null {
  if (!resume) return null

  return (resume.reason ? RESUME_MESSAGE[resume.reason] : undefined) ?? RESUME_FALLBACK
}

/**
 * The desktop's per-turn context, which MCP handlers read back. Every field but
 * one is best-effort; `localTools` is not, because a stale `true` left by an
 * earlier Desktop turn would let this one publish a tool its client cannot run.
 */
export async function persistPreviewTurnContext(
  args: PreviewChatTurnArgs,
  requestId: string,
): Promise<void> {
  await resolveTurnReply(args)
  try {
    const ownerRequestId =
      args.signedIn === true &&
      args.humanTurn &&
      !args.resume &&
      args.origin === 'user' &&
      args.actorUserId === args.userId
        ? args.messages.at(-1)?.role === 'user' && args.messages.at(-1)?.id
        : undefined

    // A channel wake is delivered as a trigger. Never authorize a batch
    // carrying a webhook, a scheduled event or another channel alongside it.
    const incoming = turnInputMessages(args.messages)
    const source = incoming.length === 1 ? parseMessageMetadata(incoming[0]?.metadata) : undefined
    const channelId =
      source?.source === 'agent.resource' &&
      source.sender.id.startsWith(CHANNEL_SENDER_PREFIX) &&
      source.sender.id.slice(CHANNEL_SENDER_PREFIX.length)
    const pluginWake =
      args.origin === 'trigger' &&
      !args.scheduledTriggerId &&
      !args.resume &&
      incoming.length === 1 &&
      incoming.every((message) => {
        const metadata = parseMessageMetadata(message.metadata)

        return (
          message.id.startsWith('plugins-') &&
          metadata?.source === 'agent.resource' &&
          metadata.sender.type === 'system' &&
          metadata.sender.id === 'mexerica:plugins'
        )
      })
    const notebookSource =
      ownerRequestId && isDirectTaskTurn(args, 0)
        ? { messageId: ownerRequestId }
        : args.origin === 'trigger' &&
            !args.scheduledTriggerId &&
            !args.resume &&
            channelId &&
            source?.channelPost?.id
          ? { channelId, messageId: source.channelPost.id }
          : undefined

    await setConversationPreviewContext(args.sessionId, args.teamId, {
      ...(notebookSource && args.run.streamId
        ? { notebookSource: { ...notebookSource, streamId: args.run.streamId } }
        : {}),
      ...(ownerRequestId ? { ownerRequestId } : {}),
      ...(pluginWake && args.run.streamId
        ? { pluginWake: { streamId: args.run.streamId, messageId: incoming[0]!.id } }
        : {}),
      activeTurnKey: requestId,
      activeTurnOrigin: args.origin,
      ...(personsOwnTurn(
        args,
        incoming.map((message) => message.id),
      )
        ? { activeTurnHuman: true as const }
        : {}),
      ...(args.origin === 'trigger' && args.scheduledTriggerId
        ? { activeScheduledTriggerId: args.scheduledTriggerId }
        : {}),
      ...(args.localToolsEnabled ? { localTools: true } : {}),
      ...(args.secretCardEnabled ? { secretCard: true } : {}),
      ...(args.diagramId ? { diagramId: args.diagramId } : {}),
      ...(args.kubeContext ? { kubeContext: args.kubeContext } : {}),
    })

    return
  } catch (err: unknown) {
    traceAgentChatError('agent.chat.preview_context.error', err, args.run.trace, {})
  }
  // A stale `true` left by an earlier turn is this turn's own answer anyway.
  if (args.localToolsEnabled) return
  // This client runs no local tools, so it must not inherit an earlier Desktop
  // turn's capability. If the revoke cannot land either, the turn stops rather
  // than run with a capability nothing can substantiate.
  await clearConversationPreviewLocalTools(args.sessionId, args.teamId)
}

export type PreparedPreviewTurn = {
  memory: PreviewTurnMemory | null
  personalMemory?: ReturnType<typeof personalMemoryForTurn>
  systemPrompt: string | undefined
  accessOptions: PreviewSessionAccessOptions
  /** Everything but the user's own words, prompted ahead of them. */
  message: string
  /** The user's own words, prompted last so a leading slash command reaches the agent. */
  text: string
  attachments: RuntimeAttachment[]
  freshSessionMessage: (uncertain?: boolean) => string
  /** Queued-while-idle messages folded into the first prompt; persisted too. */
  carried: PendingUserMessage[]
  clearActiveTurn: () => Promise<void>
  openPromptSuggestion: () => Promise<void>
}

async function resolveTurnClientTime(args: {
  turn: PreviewChatTurnArgs
  actorUserId: string
  conversationRead:
    | { ok: true; conversation: Awaited<ReturnType<typeof getConversationBySessionId>> }
    | { ok: false; conversation: null }
  now: Date
}) {
  const { turn, actorUserId, conversationRead, now } = args

  if (turn.endpoint.provider === 'mexerica-engine') return EMPTY_PROMPT_CACHE_TIME
  try {
    return await resolvePromptCacheTime({
      teamId: turn.teamId,
      userId: actorUserId,
      sessionId: turn.sessionId,
      ...(conversationRead.ok
        ? { conversation: conversationRead.conversation }
        : { conversationReadFailed: true }),
      now,
    })
  } catch (err: unknown) {
    traceAgentChatError('agent.chat.preview_prompt.error', err, turn.run.trace, {})
    throw err
  }
}

export async function preparePreviewTurn(
  args: PreviewChatTurnArgs,
  requestId: string,
): Promise<PreparedPreviewTurn> {
  const { sessionId, userId, teamId } = args
  const actorUserId = args.actorUserId ?? userId
  const userTexts = getUserMessageTexts(args.messages)

  const conversationRead = await getConversationBySessionId(sessionId).then(
    (doc) => ({ ok: true as const, conversation: doc }),
    () => ({ ok: false as const, conversation: null }),
  )
  const { conversation } = conversationRead
  // If the full read failed, check the marker separately before allowing ordinary tools.
  const coordinationOnly = conversation
    ? isBerga(conversation)
    : await isBergaSession(sessionId).catch((err: unknown): never => {
        traceAgentChatError('agent.chat.preview_prompt.error', err, args.run.trace, {})
        throw new AppError(
          503,
          'conversation_read_unavailable',
          `Could not classify conversation ${sessionId}`,
          undefined,
          { cause: err },
        )
      })
  const resolvedClientTime = await resolveTurnClientTime({
    turn: args,
    actorUserId,
    conversationRead,
    now: new Date(),
  })

  await persistPreviewTurnContext(args, requestId)
  const [memory, systemPrompt, compactionSummary, drained, toolsVersion, language] =
    await Promise.all([
      resolvePreviewTurnMemory({
        sessionId,
        userId: actorUserId,
        teamId,
        requestId,
      }).catch((err: unknown): PreviewTurnMemory | null => {
        traceAgentChatError('agent.chat.preview_memory.error', err, args.run.trace, {})

        return null
      }),
      buildPreviewSystemPrompt({
        ...(coordinationOnly ? { coordinationOnly } : {}),
        provider: args.endpoint.provider,
        runtimeId: args.endpoint.runtimeId,
        userId: actorUserId,
        conversationOwnerUserId: userId,
        teamId,
        sessionId,
        locale: args.locale,
        ...(args.slackThread ? { slackThread: args.slackThread } : {}),
        promptCacheTime: { resolved: resolvedClientTime },
      }).catch((err: unknown): string | undefined => {
        traceAgentChatError('agent.chat.preview_prompt.error', err, args.run.trace, {})
        if (err instanceof PromptCacheTimeReadError) throw err

        return undefined
      }),
      previewCompactionSummary(sessionId, userId),
      turnQueue(args, actorUserId).then(reply(requestId, args)),
      nuphosToolsVersion({
        userId: actorUserId,
        conversationOwnerUserId: userId,
        teamId,
        sessionId,
      }),
      turnLanguage(sessionId, userTexts, args.locale),
    ])
  // A channel that syncs its thread into the transcript may already hold a queued message.
  const carried = drained.filter((entry) => !args.messages.some((m) => m.id === entry.id))

  // Mexerica: only a send typed alone is the owner's own request (owner-typed.ts).
  await settleOwnerRequest({ sessionId, teamId, turnKey: requestId }, carried.length)

  // A queued MCP instruction can join a direct send after the original
  // context was stamped. Drop its grant before the runtime gets a prompt.
  if (carried.length && (!conversation || isBot(conversation))) {
    await agentConversations().updateOne(
      { sessionId, teamId, 'claudeCodePreviewContext.activeTurnKey': requestId },
      {
        $unset: {
          'claudeCodePreviewContext.notebookSource': '',
          'claudeCodePreviewContext.pluginWake': '',
        },
      },
    )
  }
  const messages = turnPromptMessages(args.messages, args.resume)
  const inputs = turnInputMessages(messages)
  const inputCount = args.resume ? 0 : inputs.length

  // Mexerica: a turn any of whose inputs was said in a live call is a voice turn (voice/relay/origin.ts).
  await settleVoiceTurn(
    {
      sessionId,
      userId,
      streamId: args.run.streamId,
      typedByOwner: typedByOwner(args),
      engine: args.endpoint.provider,
    },
    [...(args.resume ? resumedInputs(messages) : inputs), ...carried],
  )
  // Mexerica: BERGA's intent, open requests and done actions survive a provider change.
  const continuity = await loadBergaContinuity({
    conversation: conversation?.userId === actorUserId ? conversation : null,
    teamId,
    prior: messages.slice(0, messages.length - inputCount),
  })
  const attachments = args.resume
    ? []
    : await runtimeAttachments(
        inputs.flatMap((m) => m.parts),
        { teamId, userId: actorUserId, sessionId },
      )
  // Mexerica: BERGA never reads a question's internal id, which it would repeat to the person.
  const forModel = (value: string) => (coordinationOnly ? withoutQuestionIds(value) : value)
  const { lead, text } = turnPrompt({
    resume: brandServerText(resumeMessage(args.resume)),
    inputs,
    turnContext: await withReactionsContext({
      ...args,
      turnContext: brandForModel(
        await withPageContext(args.turnContext, {
          ...args,
          coordinationOnly,
          provider: args.endpoint.provider,
        }),
      ),
    }),
    clientTimeUpdate:
      args.endpoint.provider === 'mexerica-engine' ? '' : resolvedClientTime.turnUpdate,
    carried: carried.length > 0 ? renderInjectedUserMessages(carried) : '',
    language,
  })

  return {
    memory,
    personalMemory: personalMemoryForTurn(
      args,
      requestId,
      carried.length,
      memory?.turnMemory.resolution,
    ),
    attachments,
    systemPrompt,
    accessOptions: {
      humanTurn: args.humanTurn,
      ...(coordinationOnly ? { coordinationOnly } : {}),
      ...(args.endpoint.provider === 'mexerica-engine'
        ? {
            engine: {
              turn: requestId,
              runtime: args.endpoint.runtimeId ?? '',
              channels: [...new Set(args.run.channelIds ?? [])],
            },
          }
        : {}),
      toolsVersion,
      parentSessionId: conversation?.parentSessionId,
      sessionHomeEpoch: conversation?.sessionHomeEpoch,
      bot: isBot(conversation),
      agentRuntime: args.endpoint.provider, // holds Antigravity to the tool budget
    },
    message: forModel(lead()),
    text: forModel(text),
    freshSessionMessage: (uncertain?: boolean) =>
      forModel(
        lead(
          previewHistoryPreamble(messages, compactionSummary, uncertain, inputCount, continuity),
        ),
      ),
    carried,
    clearActiveTurn: async () => {
      await clearConversationPreviewTurn(sessionId, teamId, requestId).catch((err: unknown) => {
        traceAgentChatError('agent.chat.preview_active_turn_clear.error', err, args.run.trace, {})
      })
      // What it posted in channels this turn wakes their other agents now, once.
      await wakeAfterTurn(sessionId).catch((err: unknown) => {
        traceAgentChatError('agent.channel.wake_after_turn.error', err, args.run.trace, {})
      })
    },
    openPromptSuggestion: () =>
      openConversationPromptSuggestion(sessionId, teamId, requestId).catch((err: unknown) => {
        traceAgentChatError('agent.chat.prompt_suggestion_open.error', err, args.run.trace, {})
      }),
  }
}

/** The carried queue as transcript messages (empty when nothing was queued). */
export function carriedUserMessages(carried: PendingUserMessage[]): UIMessage[] {
  return carried.map((entry) => ({
    id: entry.id,
    role: 'user',
    metadata: entry.metadata,
    parts: [{ type: 'text', text: entry.renderedText }],
  }))
}
