// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { outsideHiddenSessions } from '@/lib/identity/token-team-scope'

import type { ConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import type { AgentClientMeta, AgentConversation, AgentCredentialAccess } from '@/lib/agent/db'
import type { LostPrompt } from '@/lib/agent/lost-prompt'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { PendingUserMessage, QueuedChatTurn } from '@/lib/agent/pending-message-types'
import type { LarkReplyToolContext, SlackReplyToolContext } from '@/lib/agent/tools-skilled/types'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { CompactionTarget } from '@/mexerica/auto-compaction/policy'
import type { CompactionEvidence } from '@/mexerica/manual-compaction/outcome'
import type { UIMessage } from 'ai'

export type AgentRunFrameSink = {
  frame: (raw: string) => void
  // Called once, after the run's terminal frame has been delivered.
  done: () => void
}

export type TriggerRunParams = {
  botTopicDelivery?: true
  botTopicQuestionIds?: string[]
  scheduledTriggerId?: string
  /** Mexerica (MEP-1790): the automation this turn runs, by its schedule or by Run now. */
  automationId?: string
  automationInstructions?: string
  packageRoutineId?: string
  /** A chosen recovery can only use the runtime and account that were verified. */
  recoveryAccount?: { runtimeId: string; accountKey: string }
  /** Its owner watches this run and answers what it asks: what the automation was when it started. */
  rehearsal?: string
  triggerTimeoutSeconds?: number
  // Actor for this turn. Tools and credentials always resolve as this user.
  userId: string
  // Durable conversation owner when a shared external thread is continued by
  // another teammate. Defaults to `userId`.
  conversationOwnerUserId?: string
  nuphosToken?: string
  teamId: string | undefined
  sessionId: string
  messages: UIMessage[]
  firstMessage: string
  /** Background shown to the model beside this turn's message, never stored in it. */
  turnContext?: string
  credentialAccess?: AgentCredentialAccess
  /** An agent opens this conversation: `credentialAccess` is all it starts with, even when unset. */
  openedByAgent?: true
  source?: string
  compactionTarget?: CompactionTarget
  /** Mexerica (MEP-1981): the person asked for this compaction; nothing of it is stored or shown. */
  onManualCompaction?: (evidence: CompactionEvidence) => void
  /** Trigger-created conversations list under their Trigger; channel bridges remain chats. */
  trigger?: ConversationTriggerRun
  // 'trigger' (Trigger-fired: no trigger tools, Full Access); interactive
  // channels omit it and default to 'user'.
  origin?: AgentSessionOrigin
  client?: AgentClientMeta
  /** The agent a new conversation runs on, already checked against the caller. */
  runtimeId?: string
  /** The model and effort a new conversation starts with, already checked against its agent. */
  initialSessionConfig?: RuntimeDefaults
  /** The Bot a new conversation starts under, already checked against the caller: its credentials and mode apply. */
  parentSessionId?: string
  webhookId?: string // nuphos_ask's webhook_id, already checked.
  locale?: string
  slackReply?: SlackReplyToolContext
  larkReply?: LarkReplyToolContext
  frameSink?: AgentRunFrameSink
  /** The connection dropped with the turn left to the runtime. */
  onPromptLost?: (prompt: LostPrompt) => void
  /** The connection dropped after the agent had acted: nothing of the turn is sent again. */
  onCutAfterActing?: () => void
  /** A refused turn is not recorded as interrupted; the caller requeues its messages. */
  clientResendsRefusal?: boolean
  /** An agent out of usage is not recorded either; the caller requeues its messages. */
  waitsOutUsage?: boolean
  /** The queued message it runs: if a usage limit cuts the turn, what goes on is asked in its place. */
  startedBy?: PendingUserMessage
  /** How many more messages it runs with that one. */
  startedWith?: number
  /** The channels whose posts this turn answers. */
  channelIds?: string[]
  /** Only channel posts started this turn: its end is not pushed to the owner. */
  channelWoken?: boolean
}

export type AgentRunOutcome = {
  status: 'completed' | 'paused' | 'failed'
  finishReason?: string
  pauseReason?: string
  /** Mexerica (MEP-1627): `finishReason` reads 'stop' for a turn a limit cut off too. */
  ranToEnd?: true
  /** Mexerica (MEP-1768): why the agent said this automation run found nothing new. */
  noNews?: string
}

export type ClaimOrEnqueueArgs = {
  userId: string
  sessionId: string
  message: PendingUserMessage
  actorUserId?: string
}

export type ChannelTurnArgs = ClaimOrEnqueueArgs & {
  onQueued?: (activeActorUserId?: string) => Promise<void>
}

export type ClaimOrEnqueueResult =
  | { mode: 'run'; release: () => void; carried: PendingUserMessage[] }
  | { mode: 'queued'; activeActorUserId?: string }
  // The caller must surface that this message could not be parked.
  | { mode: 'dropped' }

export type QueuedTurnTiming = { pollMs: number; timeoutMs: number }

export type QueuedTurnResult =
  | { mode: 'run'; release: () => void; carried: PendingUserMessage[] }
  // Another turn drained the message and answers it.
  | { mode: 'taken' }
  // It never got a turn; it is off the queue so it cannot surface later.
  | { mode: 'expired' }

export type ChannelTurnResult = QueuedTurnResult | { mode: 'dropped' }

export type TurnRunner = {
  runAgentForTrigger: (params: TriggerRunParams) => Promise<AgentRunOutcome>
  claimAgentRunOrEnqueue: (args: ClaimOrEnqueueArgs) => Promise<ClaimOrEnqueueResult>
  admitChannelTurn: (args: ChannelTurnArgs, timing?: QueuedTurnTiming) => Promise<ChannelTurnResult>
  claimAgentRunForSession: (userId: string, sessionId: string) => Promise<(() => void) | null>
  hasActiveAgentRunForSession: (userId: string, sessionId: string) => Promise<boolean>
  launchQueuedChatTurn: (
    conversation: AgentConversation,
    item: PendingUserMessage & { chat: QueuedChatTurn },
    release: () => void,
  ) => Promise<void>
  /** Mexerica (MEP-1969): a conversation's Stop, for code below the routes. */
  stopConversationTurn: (
    conversation: AgentConversation,
    options?: { human?: boolean },
  ) => Promise<unknown>
}

let defaults: TurnRunner | undefined
let overrides: Partial<TurnRunner> | undefined

/** Called by the application entry point, before workers or bridges start. */
export function configureTurnRunner(runner: TurnRunner): void {
  defaults = runner
}

function resolve<K extends keyof TurnRunner>(name: K): TurnRunner[K] {
  const method = overrides?.[name] ?? defaults?.[name]

  if (!method) throw new Error(`Turn runner is not configured for ${name}`)

  // Mexerica (MEP-1574): a turn asked for by an agent is its own session's, not that agent's request.
  return ((...args: never[]) =>
    outsideHiddenSessions(() =>
      (method as (...input: never[]) => unknown)(...args),
    )) as TurnRunner[K]
}

// Some bridges capture individual methods at import time. Resolve each at call time.
export const turnRunner: TurnRunner = {
  runAgentForTrigger: (...args) => resolve('runAgentForTrigger')(...args),
  claimAgentRunOrEnqueue: (...args) => resolve('claimAgentRunOrEnqueue')(...args),
  admitChannelTurn: (...args) => resolve('admitChannelTurn')(...args),
  claimAgentRunForSession: (...args) => resolve('claimAgentRunForSession')(...args),
  hasActiveAgentRunForSession: (...args) => resolve('hasActiveAgentRunForSession')(...args),
  launchQueuedChatTurn: (...args) => resolve('launchQueuedChatTurn')(...args),
  stopConversationTurn: (...args) => resolve('stopConversationTurn')(...args),
}

/** Legacy suite overrides. Prefer passing a runner directly to the consumer. */
export function installTurnRunner(fake: Partial<TurnRunner>): void {
  overrides = fake
}

export function resetTurnRunner(): void {
  overrides = undefined
}
