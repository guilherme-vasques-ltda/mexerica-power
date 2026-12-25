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

export type ToolApprovalResult = {
  ok: boolean
  resolved?: boolean
  late?: boolean
  status?: 'answered' | 'answered_in_chat'
  delivery?: 'pending' | 'delivered' | 'failed'
  resolutionId?: string
}

export type AgentStartArgs = {
  /** Mexerica (MEP-796): wait up to 24 hours on the server for an offline computer. */
  computerWait?: { intentId: string }
  /** Mexerica (MEP-796): an offline computer answers with an offer to wait, not a failure. */
  offlineComputerPolicy?: 'ask'
  attachmentScope?: string
  /** Mexerica (MEP-1447): one-time receipt for the PDF and WAV parts the person confirmed; never stored. */
  responsesAttachments?: SendMeta
  keepUnsent?: 'first' | 'turn'
  decisionReplyTo?: string
  streamId: string
  sessionId: string
  teamId?: string
  messages: unknown[]
  baseIndex?: number
  locale?: string
  url?: string
  kubeContext?: string
  canvasContext?: string
  resume?: boolean
  resumeFrom?: number
  continueAfterInterruption?: boolean
  resumeReason?: 'permission-decision' | 'approval-decision' | 'client-tool'
  credentialAccess?: AgentCredentialSelection
  /** Authorization mode for a conversation being created by this call. */
  permissionMode?: 'auto' | 'bypass'
  agentRuntime?: AgentProvider
  runtimeId?: string
  /** Model settings picked before this conversation existed. */
  initialSessionConfig?: SessionConfigPick
  /** The project folder a new task works in. */
  workspace?: { kind: 'folder'; path: string }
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
  call?: { title: string; input?: unknown; risk?: unknown; automation?: unknown }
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
    decision: 'allow' | 'reject',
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
  questions?: { choices?: string[]; text?: string }[]
  /** Given in the Inbox: its record in the chat says so. */
  answeredIn?: 'inbox'
  /** Mexerica: the earlier question whose answer Berga suggested and the person confirmed. */
  suggestedFrom?: string
  /** Mexerica: the revision of the question it answers, as the card showed it. */
  revision?: number
}
