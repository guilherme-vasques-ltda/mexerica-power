// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CatalogCard, catalogDecision } from '../mexerica/mcp-catalog-contract.ts'
import type { SendMeta } from '../mexerica/responses-attachments/contract.ts'
import type { AgentProvider } from '../types/runtime.ts'
import type { AgentCredentialSelection } from './agent-types.ts'
import type { SessionConfigPick } from './session-config-types.ts'

export type ToolApprovalIdentity = {
  waitId: string
  resolutionId: string
  /** Mexerica: how long the owner allows this same read, on a card that offers it. */
  duration?: 'sevenDays'
}

/** `again` has the Bot ask once more and `dismiss` closes an expired request: neither allows anything. */
export type ToolApprovalChoice = 'allow' | 'reject' | 'again' | 'dismiss'

export type ToolApprovalResult = {
  ok: boolean
  resolved?: boolean
  late?: boolean
  status?: 'answered' | 'answered_in_chat'
  delivery?: 'pending' | 'delivered' | 'failed'
  resolutionId?: string
}

export type AgentStartArgs = {
  /** Uses the versioned admission path for an explicitly required Berga reviewer. */
  requiredReview?: true
  /** Mexerica (MEP-796): its sender chose to wait up to 24 hours for an offline computer. */
  computerWait?: { intentId: string }
  /** Offer that wait (409 `computer_wait_available`) when the computer is offline mid-send. */
  offlineComputerPolicy?: 'ask'
  attachmentScope?: string
  /** Mexerica (MEP-1447): one-time receipt for the PDF and WAV parts the person confirmed; never stored. */
  responsesAttachments?: SendMeta
  /** Mexerica (MEP-725): a message this device keeps and sends later if no answer comes back. */
  keepUnsent?: 'first' | 'turn'
  decisionReplyTo?: string
  streamId: string
  sessionId: string
  teamId?: string
  messages: unknown[]
  /** Absolute transcript index of messages[0] when the tab holds only a
   *  paginated tail; the backend hydrates the stored prefix. */
  baseIndex?: number
  locale?: string
  url?: string
  kubeContext?: string
  canvasContext?: string
  resume?: boolean
  resumeFrom?: number
  /** Auto-resuming a stream that ended without an atlas-turn-complete signal: the
   *  backend adds a "continue from where you left off" system message. */
  continueAfterInterruption?: boolean
  /** Why the turn is being continued. 'permission-decision' = an admin just decided an
   *  inline permission proposal, so the backend words the nudge as a clean pause. */
  resumeReason?: 'permission-decision' | 'approval-decision' | 'client-tool'
  credentialAccess?: AgentCredentialSelection
  /** Authorization mode for a conversation being created by this call; the backend honours
   *  it only then, and the renderer stops sending it once the session exists. */
  permissionMode?: 'auto' | 'bypass'
  agentRuntime?: AgentProvider
  runtimeId?: string
  /** Model settings picked before this conversation existed. */
  initialSessionConfig?: SessionConfigPick
  /** The project folder a new task works in. */
  workspace?: { kind: 'folder'; path: string }
  /** Mexerica (MEP-2722): `workspace` is the copy the plan is made in, `source` the project itself. */
  planFirst?: { source: string }
  /** The team project a new task opens in (MEP-500). */
  mexericaProjectId?: string
  /** The person's group in that project (Projects area); an older server ignores it. */
  mexericaProjectGroupId?: string
}

/** Mexerica (MEP-1830): a waiting action in plain words, and whether it can be asked for again. */
export type ApprovalExplanation = { text: string; more: boolean }

export type NativeCuaApprovalSummary = {
  tool: string
  pid?: number
  frontmost?: true
  origin?: string
  characters?: number
  key?: string
  modifiers?: ('command' | 'control' | 'option' | 'shift')[]
}

/** What a waiting approval asks: the call, and what of it must be read before it is allowed. */
export type ToolApprovalDetails = {
  summary?: NativeCuaApprovalSummary
  /** Absent from a server that only knows the summary. */
  call?: {
    title: string
    input?: unknown
    risk?: unknown
    automation?: unknown
    payment?: unknown
  }
}

export type AgentDecisionApi = {
  agentNativeCuaSummary(
    sessionId: string,
    approvalId: string,
    teamId?: string,
  ): Promise<ToolApprovalDetails>
  agentCatalogApproval(
    sessionId: string,
    teamId: string,
    decision?: ReturnType<typeof catalogDecision>,
  ): Promise<CatalogCard | undefined>
  agentResolveDecision(
    sessionId: string,
    toolCallId: string,
    teamId?: string,
    resolution?: 'answered' | 'dismissed',
    reason?: string,
  ): Promise<{ ok: boolean; resolved: boolean }>
  agentDecideToolApproval(
    sessionId: string,
    toolCallId: string,
    teamId: string | undefined,
    decision: ToolApprovalChoice,
    identity?: ToolApprovalIdentity,
  ): Promise<ToolApprovalResult>
  agentSnoozeDecision(
    sessionId: string,
    requestId: string,
    teamId: string | undefined,
    until: string | null,
  ): Promise<{ ok: boolean; snoozedUntil: string | null }>
  /** Mexerica: asks the Bot to say an open question in other words; it stays open. */
  agentExplainDecision(
    sessionId: string,
    requestId: string,
    teamId: string | undefined,
  ): Promise<{ ok: boolean }>
  /** Mexerica (MEP-1830): the waiting action in plain words; it is never decided by this. */
  agentExplainToolApproval(
    sessionId: string,
    waitId: string,
    teamId: string | undefined,
    locale: string,
  ): Promise<ApprovalExplanation>
  agentAnswerDecision(
    sessionId: string,
    requestId: string,
    teamId: string | undefined,
    answer: DecisionAnswer,
  ): Promise<{ ok: boolean }>
}

/** A person's answer to a question: picked options, typed text, or one per question. */
export type DecisionAnswer = {
  choices?: string[]
  text?: string
  attachments?: string[]
  questions?: { choices?: string[]; text?: string; attachments?: string[] }[]
  /** Given in the Inbox: its record in the chat says so. */
  answeredIn?: 'inbox'
  /** Mexerica: the earlier question whose answer Berga suggested and the person confirmed. */
  suggestedFrom?: string
  editedSuggestion?: true
  /** Mexerica: the revision of the question it answers, as the card showed it. */
  revision?: number
}
