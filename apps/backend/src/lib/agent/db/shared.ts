// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { db } from '@/lib/db'
import { tokenTeamFilter, withoutHiddenSessions } from '@/lib/identity/token-team-scope'

import type { SessionResource } from '../session-resources'
import type { GeneralAccess } from './access'
import type { ArchiveChange } from './archive-log'
import type { ChannelFields } from './channels'
import type { AgentCredentialAccess } from './credential-access'
import type { ConversationTaskState } from '../task-state'
import type { SettingsChange } from './settings-history'
import type { ConversationTimelineEvent } from './timeline-events'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { AgentMessageOrigin, AgentSessionOrigin } from '@/lib/agent/message-origin'
import type { AgentTokenUsageSummary } from '@/lib/agent/token-usage'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'
import type { StoredReceipt } from '@/mexerica/bot-bridge/receipts'
import type { PendingUnsignedSteer } from '@/mexerica/connector-provenance-steer'
import type { ComposerSend } from '@/mexerica/decision-cards/chat-reply'
import type { ApprovalCard } from '@/mexerica/decision-cards/store'
import type { TaskYes } from '@/mexerica/personal-areas-tools/task-yes'
import type { GmailGrant } from '@/mexerica/gmail-policy'
import type { OpeningRules } from '@/mexerica/projects/rule-receipt'
import type { SessionCheckpoint } from '@/mexerica/session-checkpoint'
import type { PlanFirst } from '@/mexerica/plan-first/state'
import type { TaskPlan } from '@/mexerica/task-plan/plan'
import type { Collection, ObjectId } from 'mongodb'

export type BackgroundWorkLoss = 'session_lost' | 'unreachable'

export type ConversationPreviewAttachment = {
  /** Legacy: set by moves before they stopped minting a session id. Only
   *  getConversationPreviewAttachment reads it, and it answers "no session". */
  forceNew?: boolean
  runtimeDefaults?: RuntimeDefaults
  /** Last model settings this session confirmed; they override runtimeDefaults
   *  on the chip and when the session is recreated (see storedPick). */
  sessionConfig?: SessionConfigOption[]
  openabSessionId: string
  runtimeUrl: string
}

// Legacy forceNew attachments name sessions the runtime never issued.
// Normalize them for every reader; the next prompt replaces the attachment.
export function liveAttachment(
  conversation: Pick<AgentConversation, 'claudeCodePreview'> | null | undefined,
): ConversationPreviewAttachment | null {
  const attachment = conversation?.claudeCodePreview

  return !attachment || attachment.forceNew ? null : attachment
}

// Desktop context MCP calls cannot carry themselves (they only know the conversation id).
export type ConversationPreviewContext = {
  diagramId?: string
  kubeContext?: string
  /** Exact active chat turn; MCP requests use it to durably join tool memory
   * activity back to the turn accumulator across backend replicas. */
  activeTurnKey?: string
  /** Who sent the latest turn; in a shared conversation, not always its owner. Kept after the turn
   * ends: what it left running is still theirs. */
  activeTurnUserId?: string
  /** The turn whose sender lost the computer while it was active; it is not sent to the Agent. */
  revokedTurnKey?: string
  /** The computer was told to stop what someone who lost it had there. */
  revokedStopAt?: Date
  /** Native model submitted for this turn, independent of subsequent picker changes. */
  replyOrigin?: ReplyOrigin
  /** Mexerica: turn key preserved across forced-pause/shutdown handoff until adoption or a newer turn. */
  handedOffTurnKey?: string
  /** Mexerica: atomic adoption lease stamped on acquisition and confirmed before loadSession. */
  handoffAdoptionId?: string
  /** Mexerica: expiry timestamp of the active handoff adoption lease. */
  handoffAdoptionExpiresAt?: Date
  /** Mexerica: monotonic epoch incremented on every authorized handoff adoption transfer. */
  handoffEpoch?: number
  ownerRequestId?: string
  directTurnNonce?: string
  /** The signed-in owner chose this reviewer for the active Berga turn. */
  requiredReviewer?: import('@/mexerica/berga/reviewer-pick').ReviewerPick
  /** Mexerica: text the owner did not send from their signed-in app joined that turn. */
  unsignedText?: true
  /** Origin of that active turn; conversation-principal writes that must come
   * from a live user (e.g. Instructions) require `user`. */
  activeTurnOrigin?: AgentSessionOrigin
  /** Mexerica (MEP-716): that turn is a person's own; absent for delegations and automations. */
  activeTurnHuman?: true
  activeLookupLimit?: string
  activeTurnCompaction?: true
  botTopicAnswerOnly?: true
  activeScheduledTriggerId?: string
  activePackageConnections?: string[]
  /** Mexerica: that turn runs a routine its complete Agent brought, with no list of connections. */
  activePackageTurn?: true
  /** Mexerica (MEP-1783): the runs in this turn that open one job per item. */
  itemRuns?: import('@/mexerica/item-jobs/run').ItemRun[]
  /** Mexerica (MEP-1768): that turn may end without telling anyone; `noNews` once its agent said so. */
  newsTurn?: { noNews?: string; fire?: { triggerId: string; messageId: string } }
  /** Mexerica (MEP-1782): the owner's stop points that turn runs under. */
  runStopPoints?: string[]
  /** Server-stamped delivery of local plugin work or a receipt, bound to the active stream. */
  pluginWake?: { streamId: string; messageId: string }
  /** The child's server-authored outcome notice opened this exact, channel-less turn. */
  threadReportRead?: { streamId: string; childSessionId: string }
  /** Server-attested app send or single channel wake. Discarded at turn end. */
  notebookSource?: { messageId: string; channelId?: string; streamId: string; singlePost?: true }
  /** Whether that turn's client declared it can run local (Desktop) tools. */
  localTools?: boolean
  secretCard?: boolean
  actionUndo?: boolean
  taskUndo?: boolean
  chartTypes?: string[]
  uiCatalog?: string[]
  /** The runtime's guess at the next user prompt; '' while the ended turn awaits one. */
  promptSuggestion?: string
  promptSuggestionTurn?: string
  promptSuggestionId?: string
}

export type AgentConversation = ConversationTaskState & {
  moderatedMessageIds?: string[]
  publicSearchPreview?: import('@/mexerica/engine/public-search-policy').SearchPreview
  _id?: ObjectId
  sessionId: string // Frontend-generated UUID
  mexericaNextPromptDisabled?: true
  userId: string // Nuphos user id
  teamId?: string
  approvalCards?: ApprovalCard[]
  mexericaTaskYeses?: TaskYes[]
  composerCardReceipts?: (ComposerSend & { done?: true })[]
  resourceLinkRevision?: number
  linkedResources?: SessionResource[]
  titleManuallySet?: boolean
  /** Mexerica: the title an agent chose. One that differs may be the person's own first words. */
  titleNamed?: string
  /** Mexerica: the Bot this Task left, or lost when it was deleted; its limits still hold. */
  heldFromBot?: string
  title: string
  /** Bot avatar picked by the owner or a manager, e.g. `05-rembrandt`. Absent = derived from sessionId. */
  avatar?: string
  visualOnlyAvatar?: true
  /** The tint a Bot's character sits on, e.g. `sky`. Absent = none. */
  avatarBackground?: string
  /** A Bot any teammate may find and bring into a chat. Absent = private, as Bots made before #5683 are. */
  public?: boolean
  /** Mexerica: teammates writing in this Agent's shared jobs may use its team MCP servers. */
  teammatesMcp?: boolean
  /** Mexerica: a short line the owner wrote about what this Agent does, shown to people only. */
  mexericaBotRole?: string
  /** Mexerica (MEP-1954): known to be owner-made in the app and eligible for shared defaults. */
  madeByOwner?: true
  /** Mexerica (MEP-2250): only new migrations. Each account must be granted individually. */
  migratedBot?: true
  /** Mexerica (MEP-1954): it was a Bot and became a Task. As a Bot again it keeps the accounts it had, and joins no other by itself. */
  wasBot?: true
  /** Mexerica (MEP-1574): no other Bot reads, messages or joins this Bot. Only its owner sets it, never a tool. */
  reservedFromBots?: true
  /**
   * Mexerica (MEP-1574): the reserved Bot whose boundary this conversation stays in after the link to it
   * is gone. Set by the write that lets the Bot into a chat, and by the one that moves a sub-agent out.
   */
  reservedMemberId?: string
  botTemplate?: {
    templateId: string
    version: string
    requirements: { provider: string; required: boolean; reason: string }[]
  }
  /** The owner's mission for this Bot, or the shared guidance for a group. */
  instructions?: string
  /** Private owner preferences for Berga. Its CEO role always comes from the server. */
  bergaPreferences?: string
  firstMessage: string
  messageCount: number
  transcriptUpdatedAt?: Date
  /** When the messages were last written; a reaction moves `transcriptUpdatedAt` only. */
  transcriptWrittenAt?: Date
  createdAt: Date
  lastActiveAt: Date
  // Archive marker, set by the owner. Archived conversations stay fully intact and
  // readable; list endpoints only hide them when asked (archived=exclude).
  archivedAt?: Date
  memberArchivedAt?: Record<string, Date> // By user id: someone else archived a shared Task for them alone.
  /** Mexerica (MEP-1385): per-user "concluded for now" mark. */
  memberSettledAt?: Record<string, Date>
  /** Mexerica (MEP-1385): per-user "snoozed until" mark. */
  memberSnoozedUntil?: Record<string, Date>
  /** Mexerica (MEP-1385): why a snooze woke early, until the person acts. */
  memberSnoozeWoke?: Record<string, { reason: 'approval' | 'question' | 'failed'; at: Date }>
  // When it was last un-archived by hand. The idle sweep counts from here as well as from
  // lastActiveAt, so a restored conversation is not filed away again an hour later.
  archiveRestoredAt?: Date
  botTopicRelayStop?: { at: Date; turnKey?: string }
  archiveLog?: ArchiveChange[] // Each archive and restore, oldest first: who, and through what.
  // Teammates beside its owner, by speaking or by invite alike: it lists for them and they may
  // read it; reply follows its computer (access.ts). Older rows also carry unread managerIds.
  participantIds?: string[]
  /** Per-person and per-Bot departures outlive the 200-event UI timeline. */
  notebookEpochs?: Record<string, number>
  notebookPublicEpoch?: number
  /** Whether the rest of the team may read; see access.ts. Absent, or an old 'reply', = 'view'. */
  generalAccess?: GeneralAccess | 'reply'
  /** Who joined, left or moved this session, shown between its messages. */
  timelineEvents?: ConversationTimelineEvent[]
  /** Every change of its agent, model, effort or fast mode. Uncapped: never evicted. */
  settingsHistory?: SettingsChange[]
  /** Bumped by each settings write; guards updateConversationSettings. */
  settingsRevision?: number
  /** Incremented at every assistant turn boundary. Absent means zero. */
  activitySeq?: number
  watcherIds?: string[] // Who gets its push notifications; see watch.ts.
  /** The owner's read marker, in `activitySeq` units. Moves back only with a new mark, below. */
  readSeq?: number
  /** Mexerica (MEP-1774): the owner's "mark as unread from here". */
  mexericaUnreadMark?: import('@/mexerica/mark-unread/mark').UnreadMark
  compactionSummary?: string
  compactionMessageCount?: number
  /** Mexerica (MEP-1551): every cut not undone, whose messages are kept apart (rewind/store.ts). */
  /** Mexerica: who asked for its last turns, for the owner's Chrome (chrome-extension/asker.ts). */
  mexericaBotPass?: import('@/mexerica/bot-questions/pass').StoredBotPass
  mexericaQuestionRefusals?: import('@/mexerica/bot-questions/refusal').QuestionRefusal[]
  mexericaChromeAsks?: import('@/mexerica/chrome-extension/asker').ChromeAsk[]
  /** Mexerica: the last stop of each person in their Chrome (chrome-extension/stop-store.ts). */
  mexericaChromeStops?: Record<string, import('@/mexerica/chrome-extension/stop-store').ChromeStop>
  /** Mexerica: when it first read, or was given, content of the person's Chrome (chrome-extension/model-lock.ts). */
  mexericaChromeReadAt?: Date
  /** When it first read the person's Gmail, Drive or Calendar (chrome-extension/web-lock.ts). */
  mexericaGoogleReadAt?: Date
  /** The sites its person lets the AI open without asking, or `*` for all (chrome-extension/web-lock.ts). */
  mexericaOpensPages?: string[]
  mexericaRewinds?: import('@/mexerica/rewind/store').RewindMark[]
  /** Mexerica (MEP-1551): when a rewind, or its undo, last ended the agent's session here. */
  mexericaRewoundAt?: Date
  /** Mexerica (MEP-1787): the last position a rewind took a message from; none after it is used again. */
  mexericaIndexFloor?: number
  /** Mexerica (MEP-1783): the owner's stop points of the run that opened this job, for all its turns. */
  jobStopPoints?: string[]
  /** Mexerica (MEP-2700): what delegating this work asked for (work-executor/contract.ts). */
  mexericaWorkRequest?: import('@/mexerica/work-executor/contract').WorkRequest
  /** Mexerica (MEP-2700): how the last turn ended and what its connection reported. */
  mexericaLastTurn?: import('@/mexerica/work-executor/contract').LastTurn
  /** Mexerica (MEP-2700): a turn handed to another run, until it is seen to end. */
  mexericaHandedTurn?: import('@/mexerica/work-executor/contract').HandedTurn
  /** Mexerica (MEP-2656): the computer's line dropped during a turn and is not back yet. */
  mexericaLineDropped?: { at: Date }
  parentSessionId?: string // The managing conversation: create_thread's opener or set_thread_parent's choice.
  /** Mexerica (MEP-2193): Skyberga's own chat, on this computer. Set on insert, by the server alone. */
  skybergaChat?: { deviceId: string }
  botTopicOf?: string
  botTopicInstructions?: string
  botTopicModel?: { runtimeId: string; modelId: string }
  webhookId?: string // The team webhook this session and its Tasks report to: nuphos_ask's webhook_id.
  // Native Mongo parent reference. Legacy vendor fields stay stored but unused.
  conversationTraceParent?: string
  credentialAccess?: AgentCredentialAccess
  mexericaGmailGrant?: GmailGrant & { revision: number }
  // Execution runtime is chosen once when the conversation is created and is
  // changed only by an explicit move. Team settings are defaults for NEW conversations;
  // they must never migrate an existing conversation between agent engines.
  agentRuntime?: OpenAbProvider
  runtimeId?: string
  runtimeLabel?: string
  /** Runtimes this conversation left, so its files there stay readable after a move. */
  previousRuntimeUrls?: string[]
  mexericaPreviousEngine?: { runtimeId: string; config?: RuntimeDefaults }
  /** Where a move between the embedded engine and Pi came from, for the way back. */
  mexericaPiMove?: {
    runtimeId: string
    config?: RuntimeDefaults
    workspace?: NonNullable<AgentConversation['workspace']>
  }
  runtimeOperation?: { token: string; expiresAt: Date }
  runtimeMigration?: {
    fromRuntimeId?: string
    toRuntimeId: string
    movedAt: Date
    movedBy: string
    /** Mexerica (MEP-2769): what the move replaced, for undoing it. Never sent to a client. */
    previous?: {
      sessionHomeEpoch?: number
      workspace?: { kind: 'folder'; path: string; runtimeId: string }
      pick?: RuntimeDefaults
    }
  }
  runtimeFallback?: { failed: string[]; at: Date } // Agents a turn failed on, skipped for an hour
  // Claude Code preview attachment: which OpenAB session carries this
  // conversation, on which runtime endpoint. Durable so any backend replica
  // reattaches to the same inner session instead of forking a new one.
  claudeCodePreview?: ConversationPreviewAttachment
  /** Why the turn that forgot the last session failed; cleared when a session opens. */
  forgottenFailure?: string
  /** Model settings picked before a session exists; the runtime applies them
   *  when it creates one. Cleared by a move, since choices are per agent. */
  initialSessionConfig?: RuntimeDefaults
  /** The project: a folder on this runtime's computer, picked when the task starts and never changed. */
  workspace?: { kind: 'folder'; path: string; runtimeId: string }
  /** Mexerica (MEP-2961): a cited Agent's side conversation for a project, and work it opened. */
  projectVisit?: { projectId: string; visitId: string }
  /** The Mexerica project a task opened in, or a Bot was moved into (MEP-500). */
  mexericaProjectId?: string
  /** Mexerica (MEP-2387): first private request and the rule revisions that reached it. */
  openingProjectRules?: OpeningRules
  /** Mexerica (MEP-1974): the project this Bot is the own one of. Set on insert, by the server alone. */
  projectBotOf?: string
  /** Mexerica (MEP-2839): the turn that project's Bot was last given its folder for, and where. */
  projectFolder?: { runtimeId: string; turnKey: string; at: Date }
  /** Mexerica (MEP-1974): the project's Bot that opened this work, at any depth. Set on insert. */
  projectBotId?: string
  /** Mexerica (MEP-2945): the project the conversation above it was in when it was opened. Set on insert. */
  bornInProject?: string
  /** Mexerica (MEP-1974): the deleted project this Bot was the own one of. Set when it is let go. */
  projectBotFrom?: string
  /** Mexerica (MEP-1353): files carried from the previous computer, relative to the workspace. */
  mexericaMovedFiles?: { folder: string; at: Date }
  mexericaTaskPlan?: TaskPlan
  /** Mexerica (MEP-2722): the person asked to approve the plan before anything changes. */
  mexericaPlanFirst?: PlanFirst
  todoAdoptionRemindedAt?: Date
  /** Mexerica (MEP-902): structured progress checkpoint written by the session's agent. */
  checkpoint?: SessionCheckpoint
  claudeCodePreviewContext?: ConversationPreviewContext
  /** Active or uncertain non-direct steer fences blocking owner_direct until cleared (MEP-900). */
  pendingUnsignedSteers?: PendingUnsignedSteer[]
  /** Set when a Bot mutated its own title via update_self; excluded from provenance labels (MEP-900). */
  titleSetByAgent?: boolean
  /** Mexerica (MEP-902): monotonic turn generation incremented on every new preview context write. */
  claudeCodePreviewGeneration?: number
  // What became of whatever the inner agent process left running — background
  // tasks, monitors, watchers. `session_lost` is a resume answering that the
  // inner session is gone; `unreachable` is reattachment giving up without
  // ever getting an answer, which is weaker and worded as such. Kept outside
  // `claudeCodePreview` so a re-attachment write cannot drop it, and durable
  // so the notice survives a backend replica roll. The next prompt consumes it.
  claudeCodePreviewWorkLost?: { at: Date; reason: BackgroundWorkLoss }
  /** sha256 of the standing instructions the attached agent was last given (see `instructionsUpdate`). */
  instructionsDigest?: string
  botStarter?: 'coordinate'
  /** `started` is the legacy one-time introduction, not an active setup lifecycle. */
  botOnboarding?: 'pending' | 'active' | 'completed' | 'started'
  webhookDispatched?: true
  metadata?: {
    locale?: string
    provider?: string
    // Originating channel of the conversation ('app', 'mcp', 'slack.*',
    // 'slack.agent', 'agent.trigger'). Set on creation only.
    source?: string
    client?: AgentClientMeta
  }
  // The memory backend owning its recall, tools and ingest: stamped once at creation, immutable
  // (SPI decision 4 / A3), from resolveForNewSession. Not metadata.provider, the source channel.
  memoryProvider?: string
  // Sticky model fallback, set once when a turn first ends with finishReason 'content-filter':
  // every later turn here runs on toModelId instead of the primary, for the conversation's life.
  modelFallback?: {
    active: boolean
    reason: 'content-filter'
    firstTriggeredAt: Date
    fromModelId: string
    toModelId: string
  }
  tokenUsage?: AgentTokenUsageSummary
} & ChannelFields

// Which external client created the conversation (MCP callers): the OAuth
// client registration name is the strongest signal ("Claude Code", "Codex"),
// with the HTTP User-Agent as the fallback for raw-token callers.
export type AgentClientMeta = {
  name?: string
  oauthClientId?: string
  userAgent?: string
}

export type { AgentCredentialAccess } from './credential-access'

/** Server-only placement of the model that wrote a private Bot reply. */
export type ReplyOrigin = {
  botSessionId: string
  runtimeId: string
  model: string
  managed: boolean
}

export type AgentMessage = {
  _id?: ObjectId
  sessionId: string
  userId: string
  messageId: string
  index: number
  role: 'user' | 'assistant'
  parts: unknown[]
  moderationRemovedAt?: Date
  /** Mexerica: its author's account was deleted and its text went with it. */
  textRemovedAt?: Date
  /** Runtime-originated assistant turn with no synthetic user message. */
  turnOrigin?: 'autonomous'
  /** Bound to the exact post on a signed-in owner's private Bot chat. */
  signedInPostId?: string
  /** Never taken from message metadata, a tool argument or an imported transcript. */
  replyOrigin?: ReplyOrigin
  /**
   * Server-only: the Bot's reply post in its owner's private 1:1 chat, stamped by channel_post from the
   * verified turn it ran in and the messages that opened that turn. Never sent to a client or a model.
   */
  botReplyTurn?: { botSessionId: string; turnKey: string; openingIds: string[] }
  publicSearchConsent?: import('@/mexerica/engine/public-search-policy').SearchConsent
  publicSearchClaimed?: true
  publicSearchClaimedTurn?: string
  publicSearchPostConsumed?: true
  /** Mexerica: server-side delivery evidence on the original external Bot request. */
  externalBotReceipt?: StoredReceipt
  /** A user turn a surface generated for a plan approval, not typed text. */
  turnKind?: 'plan-approval'
  // Where this specific message came in from, for messages that arrived over an
  // external bridge. Absent for messages typed in Nuphos and for every message
  // written before this field existed — additive, so no migration.
  metadata?: MessageMetadata
  origin?: AgentMessageOrigin
  feedback?: AgentMessageFeedback
  /** Emoji reactions, one per emoji and reactor. Never a rating, an approval or a wake. */
  reactions?: AgentMessageReaction[]
  createdAt: Date
  updatedAt: Date
}

// One person's or agent's emoji on a message. Apart from `feedback`: a 👍
// here is not a rating, and the rating is never shown to the agent.
export type AgentMessageReaction = {
  emoji: string
  by: { type: 'user' | 'agent'; id: string; name: string }
  at: Date
}

// Viewer reaction to an assistant message. One feedback per message — a later
// vote (or the optional comment from the thumbs-down dialog) replaces it.
export type AgentMessageFeedback = {
  rating: 'up' | 'down'
  comment?: string
  userId: string
  updatedAt: Date
}

// Persistent agent event trail — first-class data alongside conversations and
// messages (no TTL). One document per event; `event` is a namespaced key
// ('sandbox.created', 'memory.updated', 'credentials.accessed', …) and
// domain-specific payload lives under `data`, so new event families need no
// schema change.
export type AgentEventDoc = {
  _id?: ObjectId
  conversationId: string
  event: string
  ts: Date
  replicaId: string
  userId?: string
  data?: Record<string, unknown>
}

export const agentConversations = (): Collection<AgentConversation> =>
  db().collection<AgentConversation>('agent_conversations')

export const agentMessages = (): Collection<AgentMessage> =>
  db().collection<AgentMessage>('agent_messages')

export const agentEvents = (): Collection<AgentEventDoc> =>
  db().collection<AgentEventDoc>('agent_events')

// Keep legacy user rows reachable, but scope conversation tokens strictly to their own team.
export function withTeamScope(
  base: Record<string, unknown>,
  teamId: string | undefined,
): Record<string, unknown> {
  const tokenTeam = tokenTeamFilter(teamId)

  const hidden = withoutHiddenSessions().$nor

  if (hidden) base = { ...base, $nor: [...((base.$nor as unknown[] | undefined) ?? []), ...hidden] }
  if (tokenTeam !== undefined) return { ...base, teamId: tokenTeam }
  if (!teamId) return base

  return { ...base, $or: [{ teamId }, { teamId: { $exists: false } }] }
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
