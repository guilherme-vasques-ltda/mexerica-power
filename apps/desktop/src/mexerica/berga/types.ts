// BERGA's human routes, mounted by the server at /teams/:teamId/berga. The renderer names an
// operation; only main turns it into a path (`bergaRequest`), so no free path crosses IPC.
import type { AutopilotRuleDecision, AutopilotSettingsPatch } from './autopilot-types.ts'
import type { DelegationGuideOperation } from '../delegation-guide/contract.ts'
import type { DirectorBriefLine, DirectorOperation } from './director/director-types.ts'
import type { HistoryOperation } from './history/history-types.ts'
import type { BergaProposal } from './proposal-types.ts'
import type { BergaStep } from './step-types.ts'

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

export * from './autopilot-types.ts'
export * from './step-types.ts'
export const AUTONOMY_ID = /^[a-f0-9]{64}$/iu
export const AUTONOMY_STATUSES = [
  'suggested',
  'active',
  'expired',
  'exhausted',
  'revoked',
  'paused',
] as const
export const AUTONOMY_READS = ['berga_overview', 'berga_directory', 'list_agent_runtimes'] as const
export type AutonomyDecision = 'enable' | 'dismiss' | 'revoke'

export type AutonomyRule = {
  id: string
  revision: number
  status: (typeof AUTONOMY_STATUSES)[number]
  origin: string
  originSessionId: string
  approvedAt: string[]
  activatedAt?: string
  expiresAt?: string
  uses: number
  lastUsedAt?: string
  lastRequestId?: string
  changedAt?: string
} & AutonomyCriterion

type AutonomyCriterion =
  | { kind: 'handoff'; target: string; title?: string; prompt?: string }
  | { kind: 'read'; tool: (typeof AUTONOMY_READS)[number] }

/** A request on its way to a suggestion. The server keeps no text of it, only the count. */
export type AutonomyLearning = Pick<
  AutonomyRule,
  'id' | 'origin' | 'originSessionId' | 'approvedAt' | 'changedAt'
> &
  AutonomyCriterion

export type Autonomy = {
  rules: AutonomyRule[]
  maxUses: 10
  days: 30
  /** Absent on a server before the per-Bot view, so nothing is said about what is missing. */
  learning?: AutonomyLearning[]
  /** Every Bot with a record, even one the lists leave out. */
  originIds?: string[]
}

export type TowerPage = {
  autonomy?: Autonomy
  items: TowerItem[]
  nextCursor: string | null
  requests: BergaRequest[]
  bots: BergaBot[]
  proposals: BergaProposal[]
  asOf: string
}

export type BriefSource = 'calendar' | 'email' | 'git' | 'tasks' | 'decisions'
export type BriefSourceState = 'off' | 'watching' | 'paused' | 'no_trigger' | 'no_links'
export const BRIEF_SOURCES = ['calendar', 'email', 'git'] as const
export type OptInSource = (typeof BRIEF_SOURCES)[number]

export type BriefItem = {
  id: string
  title: string
  /** Already holds the suggestion, when there is one. */
  detail: string
  sessionId?: string
  at: string
  /** Critical and allowed to interrupt now. */
  urgent: boolean
  /** Critical, but held by quiet hours or focus. */
  held: boolean
  source?: BriefSource
  kind?: string
  verified: string[]
  unverified: string[]
  suggestion?: string
  /** The Director's summary (`kind: 'director'`); an older server sends none. */
  director?: { lines: DirectorBriefLine[] }
}

export type BriefPreferences = {
  calendar: boolean
  email: boolean
  git: boolean
  /** Minutes after local midnight, 0..1439; equal start and end mean no quiet hours. */
  quietStart: number
  quietEnd: number
  timeZone: string
  focus: boolean
  /** A daily summary of the person's tasks. */
  digest: boolean
}

export type Brief = {
  autonomySuggested?: boolean
  items: BriefItem[]
  preferences: BriefPreferences
  /** False until the person saved any preference. */
  preferencesSaved: boolean
  sources: Record<OptInSource, BriefSourceState>
  /** Inside quiet hours now. */
  quiet: boolean
  /** Some notice may interrupt now. */
  interrupt: boolean
  cadence: { everyDays: number; ignored: number }
  generatedAt: string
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

/** A Task that failed, a routine or automatic checks the server paused, or a workflow waiting for approval. */
export type BergaAttentionItem = {
  key: string
  kind: 'task_failed' | 'step_blocked' | 'routine_paused' | 'workflow_waiting' | 'autopilot_paused'
  title: string
  /** Unread notices behind an automatic-check pause. */
  unread?: number
  detail?: string
  reasonCode?: 'stalled_after_retry'
  sessionId?: string
  projectId?: string
  runId?: string
  at: string
}

export type BergaOperation =
  | { kind: 'capabilities' }
  | { kind: 'chat'; locale?: string }
  | { kind: 'tower'; cursor?: string }
  | { kind: 'attention' }
  | { kind: 'stop'; id: string }
  | { kind: 'pause'; id: string; expectedRevision: number }
  | { kind: 'resume'; id: string; expectedRevision: number }
  | { kind: 'answer'; id: string; accept: boolean }
  | { kind: 'autonomy'; id: string; revision: number; decision: AutonomyDecision }
  | { kind: 'brief' }
  | { kind: 'dismiss'; id: string }
  | { kind: 'opened'; id: string }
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
  | { kind: 'autopilotAnswerRule'; id: string; revision: number; decision: AutopilotRuleDecision }
  | DirectorOperation
  | HistoryOperation
  | DelegationGuideOperation

export type BergaResponse =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; message: string }

export type BergaHttpRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
}

/** Minutes after local midnight. */
export const isMinute = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1439
