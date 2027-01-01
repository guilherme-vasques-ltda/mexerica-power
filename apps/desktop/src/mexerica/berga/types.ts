// BERGA's human routes, mounted by the server at /teams/:teamId/berga. The renderer names an
// operation; only main turns it into a path (`bergaRequest`), so no free path crosses IPC.
import type { CouncilOperation } from '../../../shared/mexerica/council.ts'

import type { Autonomy, AutonomyDecision } from './autonomy-types.ts'
import type {
  AutopilotReviewDecision,
  AutopilotRuleDecision,
  AutopilotSettingsPatch,
} from './autopilot-types.ts'
import type { DelegationGuideOperation } from '../delegation-guide/contract.ts'
import type { TopicOperation } from '../specialist-choice/topic-contract.ts'
import type { DirectorOperation } from './director/director-types.ts'
import type { AloneOperation } from '../act-alone/types.ts'
import type { HistoryOperation } from './history/history-types.ts'
import type { BergaProposal } from './proposal-types.ts'
import type { BergaStep } from './step-types.ts'
import type { BriefAnswer, BriefPreferences } from './brief-types.ts'

export const TOWER_STATUSES = [
  'attention',
  'working',
  'waiting',
  'blocked',
  'failed',
  'ready',
  'unknown',
  'done',
] as const
export type TowerStatus = (typeof TOWER_STATUSES)[number]
export type ReportDelivery = 'queued' | 'delivered' | 'failed' | 'dropped'

export type TowerItem = {
  sessionId: string
  title: string
  botId?: string
  botName?: string
  parentSessionId?: string
  source: 'bot' | 'task'
  status: TowerStatus
  questionId?: string
  summary?: string
  reportedAt?: string
  updatedAt: string
  runtime?: string
  provider?: string
  model?: string
  reportDelivery?: ReportDelivery
  owned: boolean
  /** Who asked for it; an older server sends none. */
  requester?: { userId: string; name: string; avatarUrl?: string }
  /** The owner's project it belongs to; only on the owner's own rows. */
  project?: { id: string; name: string }
  /** Pull requests it opened; only on the owner's own rows. */
  prs?: TowerPullRequest[]
}

export type TowerPullRequest = {
  number: number
  state: 'open' | 'merged' | 'closed'
  url: string
  repo?: string
}

export type BergaRequest = {
  pause?: {
    id: string
    revision: number
    state: 'running' | 'pausing' | 'paused'
    pendingCount: number
    startingCount: number
    runningCount: number
    waitingCount: number
    uncertainCount: number
  }
  id: string
  title: string
  status: string
  createdAt: string
  originSessionId: string
  steps: BergaStep[]
  canStop: boolean
  canInspectAdjustments?: true
}

export type BergaBot = {
  botId: string
  name: string
  summary: string
  runtimeId?: string
  runtime?: string
  provider?: string
  model?: string
  ready: boolean
  busy: boolean
  capabilities: string[]
  /** `group`: a teammate's Bot, reached through a group; its machine and rule stay private. */
  access?: 'delegate' | 'group'
  owned?: boolean
  unavailable?: string
  resetsAt?: string
  rule?: string
  checkedAt?: string
  meetingJoin?: {
    status: 'team' | 'managed' | 'paused' | 'key_rejected' | 'not_configured' | 'unknown'
    chat?: string
  }
}

export * from './proposal-types.ts'

export * from './autonomy-types.ts'
export * from './autopilot-types.ts'
export * from './step-types.ts'
export * from './brief-types.ts'

export type TowerPage = {
  autonomy?: Autonomy
  items: TowerItem[]
  nextCursor: string | null
  requests: BergaRequest[]
  bots: BergaBot[]
  proposals: BergaProposal[]
  asOf: string
}

export type RoutePolicy = {
  runtimeIds?: string[]
  models?: string[]
  model?: string
  effort?: string
  maxRunsPerMonth?: number
  maxCostUsdPerMonth?: number
  summary?: string
  capabilities?: string[]
}

export type RouteRuntime = {
  runtimeId: string
  label: string
  provider: string
  kind: string
  ready: boolean
  unavailable?: string
  current: boolean
  allowed: boolean
}

export type RouteView = {
  botId: string
  revision: number
  policy: (RoutePolicy & { updatedAt?: string }) | null
  rule: string
  runtimes: RouteRuntime[]
  usage: { month: string; runs: number; measuredCostUsd?: number; unmeasuredTurns: number }
  receipts: { at: string; runtime?: string; model?: string; effort?: string; reason: string }[]
}

export type ProposalAnswer = { sessionId?: string; requestId?: string }

/**
 * A Task that failed, a routine or automatic checks the server paused, or a workflow waiting for
 * approval or for a choice after a failed step. A repair is approved on its card, where the change is shown.
 */
export type BergaAttentionItem = {
  key: string
  kind:
    | 'task_failed'
    | 'step_blocked'
    | 'routine_paused'
    | 'routine_reconnect'
    | 'autopilot_paused'
    | 'autopilot_review'
    | 'page_check'
    | 'workflow_waiting'
    | 'workflow_repair'
    | 'workflow_failed'
  title: string
  /** Unread notices behind an automatic-check pause. */
  unread?: number
  /** Automatic checks run and notices opened in the period behind the monthly question. */
  scans?: number
  opened?: number
  checkDay?: 14 | 28
  detail?: string
  reasonCode?: 'stalled_after_retry'
  sessionId?: string
  projectId?: string
  runId?: string
  resultWithheld?: true
  triggerId?: string
  configRevision?: number
  routineId?: string
  recoveryId?: string
  routineReconnect?: 'waiting' | 'ready' | 'check'
  at: string
}

export type MissedRequestChoice = 'open' | 'resume' | 'resolved' | 'dismissed'
export type MissedRequestChange =
  { enabled: boolean } | { id: string; conversationId: string; choice: MissedRequestChoice }

export type BergaOperation =
  | TopicOperation
  | { kind: 'capabilities' }
  | { kind: 'correctionDestination'; sessionId: string }
  | {
      kind: 'confirmCorrection'
      sessionId: string
      originSessionId: string
      messageId: string
      excerpt: string
      replaces?: string
    }
  | { kind: 'chat'; locale?: string }
  | { kind: 'tower'; cursor?: string }
  | { kind: 'attention' }
  | { kind: 'readAdjustments'; id: string }
  | { kind: 'confirmAdjustment'; id: string; index: number; sessionId: string }
  | { kind: 'routineReconnect'; id: string; recoveryId: string; choice: 'run' | 'wait' }
  | { kind: 'stop'; id: string }
  | { kind: 'stopStep'; id: string; index: number }
  | { kind: 'startStep'; id: string; index: number; receipt: string }
  | { kind: 'pause'; id: string; expectedRevision: number }
  | { kind: 'resume'; id: string; expectedRevision: number }
  | { kind: 'answer'; id: string; accept: boolean | 'draft' }
  | { kind: 'autonomy'; id: string; revision: number; decision: AutonomyDecision }
  | { kind: 'brief' }
  | { kind: 'missedRequests' }
  | { kind: 'changeMissedRequests'; change: MissedRequestChange }
  | { kind: 'dismiss'; id: string; told?: string[] }
  | { kind: 'opened'; id: string; told?: string[] }
  | { kind: 'briefAnswer'; id: string; answer: BriefAnswer }
  | { kind: 'noticeReply'; id: string; revision: string; text: string }
  | { kind: 'confirmNoticeReply'; id: string; token: string; accept: boolean }
  | { kind: 'undoBriefRule'; id: string }
  | { kind: 'preferences'; preferences: Partial<BriefPreferences> }
  | { kind: 'route'; botId: string }
  | { kind: 'setRoute'; botId: string; revision: number; policy: RoutePolicy | null }
  | { kind: 'autopilotProposals' }
  | { kind: 'autopilotDiagnose'; locale?: string }
  | { kind: 'autopilotDismiss'; id: string }
  | { kind: 'autopilotSend'; id: string; reply?: string; locale?: string }
  | { kind: 'autopilotAudit' }
  | { kind: 'autopilotSettings' }
  | { kind: 'autopilotSetSettings'; settings: AutopilotSettingsPatch }
  | { kind: 'autopilotRules' }
  | { kind: 'autopilotSuggestRules'; locale?: string }
  | { kind: 'autopilotReview'; askedAt: string; decision: AutopilotReviewDecision }
  | { kind: 'autopilotAnswerRule'; id: string; revision: number; decision: AutopilotRuleDecision }
  | DirectorOperation
  | HistoryOperation
  | AloneOperation
  | DelegationGuideOperation
  | CouncilOperation

export type BergaResponse =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; message: string }

export type BergaHttpRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  body?: unknown
}

/** Minutes after local midnight. */
export const isMinute = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1439
