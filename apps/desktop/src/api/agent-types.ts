/* eslint-disable max-lines -- the file was at the limit; the move files types (MEP-1353) add their lines. */
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { UsedSavedAnswer } from '../../shared/mexerica/saved-answers'
import type { ConversationLifecycle } from '../mexerica/conversation-lifecycle/contract.ts'
import type { AgentProvider } from '../types/runtime.ts'
import type { AgentCredentialAccess } from './agent-credential-types.ts'
import type { AgentDecisionCardState, AgentInputRequest } from './agent-input-request.ts'
import type { AgentFace, ChannelFace } from './channel-face'
import type { UnsentWork } from './device-types.ts'
import type {
  AgentChannelPost,
  AgentMessageMention,
  AgentMessageModelHint,
  AgentMessageReply,
} from './mention-types.ts'
import type { AgentMessageReaction } from './reaction-types.ts'
import type { SessionResource } from './session-resource-types'

export type {
  AgentMessageMention,
  AgentMessageModelHint,
  AgentMessageReply,
  ChannelMention,
} from './mention-types.ts'
export type { AgentInputRequest, AgentMessageReaction }

/** Someone on a conversation: its owner, or a teammate who joined it. */
export type AgentConversationPerson = {
  id: string
  name: string
  email: string
  avatarURL?: string
  /** Former team member (removed, or account deleted) — render dimmed with a "Deactivated" tag. */
  deactivated?: boolean
  /** Mexerica: the account was deleted and anonymized; shown as "Removed person". */
  removed?: true
}

/** Who in the team may open a session without an invite; only a chat offers 'reply'. */
export type GeneralAccess = 'none' | 'view' | 'reply'
/** Mexerica (MEP-1353): the conversation's own files and whether they can follow it. */
export type ConversationMoveFilesCheck =
  | {
      count: number
      bytes: number
      overLimit?: 'files' | 'file_size' | 'total' | 'path'
    }
  | { unavailable: 'unsupported' | 'offline' }

export type ConversationMoveFilesStatus =
  'staging' | 'importing' | 'done' | 'partial' | 'failed' | 'expired' | 'superseded'

export type ConversationMoveFilesSummary = {
  moveId: string
  count: number
  bytes: number
  status: ConversationMoveFilesStatus
}

export type ConversationMoveFilesStatusView = ConversationMoveFilesSummary & {
  delivered: number
  failed: number
}

export type ProjectChangeFile = {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  size: number
  sha256?: string
}

export type ProjectChangesPreview =
  | { files: ProjectChangeFile[]; bytes: number; skipped: number }
  | { unavailable: 'unsupported' | 'offline' }

export type ProjectChangesPackage = {
  packageId: string
  path: string
  selected: { path: string; status: ProjectChangeFile['status'] }[]
}

/** Who would lose reply if the session moved to a runtime: they cannot use its computer. */
export type ConversationMoveCheck = {
  computer: { deviceId: string; label: string } | null
  losing: { id: string; name: string }[]
  /** The mover owns or manages that computer, so confirming gives them use of it. */
  canGrant: boolean
  /** Mexerica (MEP-1353): absent on old servers and for conversations with a project. */
  files?: ConversationMoveFilesCheck
  filesDestination?: 'ok' | 'unsupported'
  /** Mexerica (MEP-2769): the server can leave the response running and undo a move. */
  waitsForTurn?: true
  /** What the project folder has not sent to GitHub and would stay behind. */
  unsent?: UnsentWork
  projectChanges?: ProjectChangesPreview
}

export type ConversationMoveOptions = { whenIdle?: true; undo?: true }

/** A participant replies while they may use the computer the session runs on; else they read. */
export type ConversationAccess = 'owner' | 'reply' | 'view'

export type AgentConversationParticipant = AgentConversationPerson & {
  isOwner: boolean
  role: ConversationAccess | null
  /** Set on a channel's agent, which the Share card lists among its people. */
  agent?: AgentFace
}

export type { AgentFace, BotPresence, ChannelAgent, ChannelFace } from './channel-face'

export type AgentConversation = AgentDecisionCardState & {
  reservedFromBots?: true
  externalBotDirect?: true
  externalBotPrivateRoom?: true
  /** Answered questions whose agent has not run the answer yet, with the line their card shows. */
  waitingAnswers?: { requestId: string; note: string }[]
  /** A channel: a place where people and agents talk. It runs no agent of its own. */
  kind?: 'channel'
  external?: 'slack'
  /** Started as a group chat: never a Bot's 1:1 chat, even with one Bot in it. */
  group?: true
  groupPhoto?: string
  faces?: ChannelFace[]
  /** The server pushes this row's new activity. Absent on a server that does not say. */
  activityPushed?: boolean
  agentSessionIds?: string[]
  runtimeState?: import('../lib/runtimeExecution').RuntimeExecution
  linkedResources?: SessionResource[]
  sessionId: string
  teamId?: string
  title: string
  /** Picked bot avatar, e.g. `05-rembrandt`. Absent: the one its sessionId selects. */
  avatar?: string
  /** The tint a Bot's face sits on, e.g. `sky`. Absent: none. */
  avatarBackground?: string
  instructions?: string
  firstMessage: string
  messageCount: number
  tokenUsage?: AgentTokenUsageSummary
  /** Stable, server-normalized creation origin plus any linked Slack surface. */
  activitySource?: AgentConversationActivitySource
  /** Trigger-run conversations appear only in the trigger's history. */
  triggerRun?: AgentConversationTriggerRun
  isOwner?: boolean
  readOnly?: boolean
  /** The owner: may change the runtime and credentials. */
  canManage?: boolean
  /** May archive it: the owner for everyone, a participant in a Task for themselves alone. */
  canArchive?: boolean
  berga?: boolean
  owner?: AgentConversationPerson
  credentialAccess?: AgentCredentialAccess
  /** A Task under a Bot: the conversation whose credentials and computers it uses. */
  credentialSource?: { sessionId: string }
  transcriptUpdatedAt?: string
  createdAt: string
  lastActiveAt: string
  /** Owner-set archive marker; conversation stays intact and listable. */
  archivedAt?: string
  /** Per-viewer lifecycle (MEP-1385); absent from an older server, which is the feature announcement. */
  lifecycle?: ConversationLifecycle
  /** Where the server's lifecycle filter puts the row, automatic completion included; only on a
   *  list that asked, from a server that has it. */
  listedLifecycle?: ConversationLifecycle
  /** The conversation that opened this one as a thread; the sidebar nests it there. */
  parentSessionId?: string
  /** Mexerica (MEP-902): structured progress checkpoint written by the session's agent. */
  checkpoint?: {
    status: 'working' | 'waiting' | 'blocked' | 'done'
    summary: string
    updatedAt: string
  }
  /** Mexerica (MEP-2700): who ran the work; absent from an older server. */
  workExecution?: import('../mexerica/work-executor/types').WorkExecution
  /** A message waits here for its turn to start; older servers do not say. */
  queued?: boolean
  /** A step nobody approved in time, still to be answered; older servers do not say. */
  expiredApproval?: boolean
  /** The last structured report the agent filed on this conversation; `ready` awaits review. */
  taskReport?: { status: 'waiting' | 'ready' | 'blocked' | 'failed' | 'done'; at: string }
  workspace?: { kind: 'folder'; path: string; runtimeId: string } // Its project folder
  /** This viewer gets its push notifications. Absent from a backend that predates watching. */
  watching?: boolean
  claudeCodeRuntimeAttached?: boolean // Long-lived Claude Code runtime session
  agentRuntime?: AgentProvider
  runtimeId?: string
  runtimeLabel?: string
  engineReturnRuntimeId?: string
  /** A reply running right now, on any client. */
  activeRun?: { streamId: string; startedAt: string | null } | null
  /** Owner-only: assistant turn boundaries so far, and how many were read on any device. */
  activitySeq?: number
  readSeq?: number
  readMarkVersion?: number
  unreadFromMessageId?: string
  canMarkUnread?: true
  /** Every open question, oldest first; Desktop resolves each by id after a reply or dismissal. */
  inputRequests?: AgentInputRequest[]
  /** Ordinary questions still open on the server, including ones with a reply in the queue. */
  openAnswerRequestIds?: string[]
  botOnboarding?: 'pending' | 'active' | 'completed' | 'started'
  /** Someone asked who can sign this conversation's agent in; their message waits for it. */
  signInRequest?: AgentSignInRequest
  /** The newest message, for the row's preview: raw markdown cut short, empty for files only.
   *  `from` names its sender in a group chat, unless it was the viewer; `mine`: the viewer sent it. */
  lastMessage?: { text: string; from?: string; mine?: true }
}

export type AgentSignInRequest = {
  runtimeId: string
  requesterId: string
  requesterName: string
  askedUserIds: string[]
  askedName: string
  askedAt: string
}

export type AgentConversationActivitySource = {
  origin: 'nuphos' | 'slack' | 'trigger' | 'mcp' | 'unknown'
  linkedSlackThread: boolean
}

/** How a trigger fired, recorded per run so a schedule, a provider webhook and
 *  a Run-now press are distinguishable in the Trigger's run list. */
export type AgentTriggerRunKind = 'scheduled' | 'webhook' | 'event' | 'manual'

export type AgentConversationTriggerRun = {
  id: string
  kind?: AgentTriggerRunKind
}

export type AgentTokenUsageSummary = {
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  /** Cache-WRITE tokens: a subset of inputTokens billed at a premium
   *  (1.25x input). Absent on conversations recorded before cache-write
   *  accounting shipped. */
  cacheWriteTokens?: number
  recordCount: number
  modelCallCount: number
  toolCallCount: number
  providers: AgentTokenUsageProviderTotal[]
  costUsd?: number
  lastRecordedAt?: string
}

export type AgentTokenUsageProviderTotal = {
  provider: string
  modelId: string
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  cacheWriteTokens?: number
  recordCount: number
  costUsd?: number
}

export type AgentSlackThread = {
  workspaceId: string
  channelId: string
  threadTs: string
  url: string | null
}

export type {
  AgentConversationCredentialsResponse,
  AgentCredentialAccess,
  AgentCredentialOptions,
  AgentCredentialSelection,
} from './agent-credential-types.ts'

export type AgentActiveRun = {
  streamId: string
  startedAt: string | null
}

export type AgentMessageMetadata = {
  version: 1
  sender: {
    type: 'user' | 'agent' | 'system'
    id: string
    displayName: string
    avatarURL?: string
    agentRuntime?: AgentProvider
    /** An agent token's message: the user it acts for. */
    onBehalfOf?: { id: string; displayName: string; removed?: true }
    /** Mexerica: the person's account was deleted; the name is the app's own label. */
    removed?: true
  }
  source: 'nuphos' | 'slack' | 'discord' | 'lark' | 'whatsapp' | 'agent.thread' | 'agent.resource'
  sentAt: string
  /** The session an agent.thread message came from. */
  sourceSessionId?: string
  /** Marks a relayed topic post. The server verifies result eligibility separately. */
  botTopicRelay?: { kind: 'result' | 'question' | 'answer' }
  /** The message this one replies to. */
  replyTo?: AgentMessageReply
  /** A person's answer to question card `requestId`, posted for them; `answeredIn` if in the Inbox. */
  requestId?: string
  answeredIn?: 'inbox'
  answeredCard?: {
    body?: string
    options: string[][]
    bergaSaidAt?: string
    files?: { index: number; groupId: string; fileName: string }[]
  }
  /** A Discord author with no verified Nuphos identity; the name is theirs to choose. */
  unattested?: true
  /** Source credential recorded for a message submitted with a CLI token. */
  cliTokenId?: string
  /** Teammates it @mentions, as the server resolved them. */
  mentions?: AgentMessageMention[]
  /** Mexerica: the model the person asked for this request's subtasks (MEP-1380). */
  modelHint?: AgentMessageModelHint
  /** A channel's wake notice: the newest post it brought. */
  channelPost?: AgentChannelPost
  /** Triggers a Bot was set up with, created paused. */
  createdTriggers?: { id: string; name: string }[]
  /** Mexerica: posted by a public Bot brought in without its owner (MEP-1555). */
  guest?: true
  /** A cited Agent's reply in a project's conversation (MEP-2961). */
  projectCited?: true
  /** Mexerica: the kept answers the turn behind this post used. */
  usedAnswers?: UsedSavedAnswer[]
  /** Mexerica: the Bot started this on its own, and why (MEP-1769). */
  initiative?: { reason: string }
  /** Mexerica: a background wake of Berga, folded into one line (mexerica/berga/quiet-wakes). */
  bergaWake?: 'quiet' | 'tell'
}

export type AgentPersistedMessage = {
  metadata?: AgentMessageMetadata
  id: string
  role: 'user' | 'assistant'
  parts: unknown[]
  turnOrigin?: 'autonomous'
  turnKind?: 'plan-approval'
  stoppedByUser?: boolean
  /** First persisted at turn start for a user message, or turn end for an assistant message. */
  createdAt?: string
  /** Viewer's stored reaction to this assistant message. */
  feedback?: 'up' | 'down'
  /** Emoji reactions, grouped by emoji in first-seen order. Apart from `feedback`. */
  reactions?: AgentMessageReaction[]
}

export type {
  AgentTimelineEvent,
  AgentTimelinePerson,
  AgentTimelineRuntime,
} from './agent-timeline-types'

export type AgentConversationDetail = AgentConversation &
  import('../../shared/mexerica/rewind').RewindFields & {
    messages: AgentPersistedMessage[]
    /** The people in it besides its owner. */
    participantIds?: string[]
    /** Absolute transcript index of messages[0]; > 0 when fetched with `tail` and earlier
     *  messages exist (page backwards with agentGetConversationMessages). */
    messagesFirstIndex?: number
    runtimeState?: import('../lib/runtimeExecution').RuntimeExecution
    transcriptUpdatedAt?: string | null
    activeRun?: AgentActiveRun | null
    slackThread?: AgentSlackThread | null
    timelineEvents?: import('./agent-timeline-types').AgentTimelineEvent[]
    /** The runtime's guess at the next prompt, offered in the composer. */
    promptSuggestion?: string | null
    nextPrompt?: import('../../shared/mexerica/next-prompt').NextPromptCapability
    canStartSelectedProject?: boolean
    /** A chat the backend asks this Bot's questions in, for its owner: they show here. */
    questionsBotId?: string
  }

export type AgentConversationMessagesPage = {
  messages: AgentPersistedMessage[]
  firstIndex: number
}

export type AgentConversationsPage = {
  conversations: AgentConversation[]
  nextCursor: string | null
  hasMore: boolean
  archivedStorage?: Record<string, { bytes: number; partial: boolean }>
}
