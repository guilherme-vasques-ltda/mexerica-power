// BERGA's human routes, mounted by the server at /teams/:teamId/berga. The renderer names an
// operation; only main turns it into a path (`bergaRequest`), so no free path crosses IPC.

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
}

export type BergaStep = {
  sessionId?: string
  botId: string
  title: string
  status: string
  reason?: string
  /** A reason the app says in the person's language; `reason` is the server's text for any other. */
  reasonCode?: 'stalled_after_retry'
  routingReason?: string
  summary?: string
}

export type BergaRequest = {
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
}

export type BergaProposal = {
  id: string
  /** The Bot suggested (a new one, or the one a handoff goes to). */
  name: string
  /** What it would do, or what the handoff asks. */
  role: string
  createdAt: string
  kind?: 'bot' | 'handoff'
  botId?: string
  originSessionId?: string
}

export const AUTONOMY_ID = /^[a-f0-9]{64}$/iu
export const AUTOPILOT_PROPOSAL_ID = /^[a-f0-9]{64}$/iu
export const AUTOPILOT_VERDICTS = ['nudge', 'needs_user'] as const
export type AutopilotVerdict = (typeof AUTOPILOT_VERDICTS)[number]
export const AUTOPILOT_REASON_CODES = [
  'awaiting_confirmation',
  'transient_failure',
  'needs_decision',
  'completed',
  'unclear',
] as const
export type AutopilotReasonCode = (typeof AUTOPILOT_REASON_CODES)[number]
export const AUTOPILOT_CONFIDENCES = ['high', 'medium', 'low'] as const
export type AutopilotConfidence = (typeof AUTOPILOT_CONFIDENCES)[number]

export type AutopilotProposal = {
  id: string
  sessionId: string
  taskTitle: string
  verdict: AutopilotVerdict
  reasonCode: AutopilotReasonCode
  summary: string
  suggestedReply?: string
  confidence: AutopilotConfidence
  analyzedAt: string
}

export type AutopilotDiagnoseResult = {
  checked: number
  created: number
  failed: number
  proposals: AutopilotProposal[]
}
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
} & (
  | { kind: 'handoff'; target: string; title?: string; prompt?: string }
  | { kind: 'read'; tool: (typeof AUTONOMY_READS)[number] }
)

export type Autonomy = { rules: AutonomyRule[]; maxUses: 10; days: 30 }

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

/** A Task that failed or a routine the server paused: it waits on the person, and `sessionId` is where to open it. */
export type BergaAttentionItem = {
  key: string
  kind: 'task_failed' | 'routine_paused'
  title: string
  detail?: string
  reasonCode?: 'stalled_after_retry'
  sessionId?: string
  at: string
}

export type BergaOperation =
  | { kind: 'capabilities' }
  | { kind: 'chat'; locale?: string }
  | { kind: 'tower'; cursor?: string }
  | { kind: 'attention' }
  | { kind: 'stop'; id: string }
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

export type BergaResponse =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; message: string }

export type BergaHttpRequest = { method: 'GET' | 'POST' | 'PUT'; path: string; body?: unknown }

/** Minutes after local midnight. */
export const isMinute = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1439
