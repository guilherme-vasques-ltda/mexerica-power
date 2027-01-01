// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
type Origin = 'saved' | 'legacy' | 'review' | 'human'
export type Governance = {
  revision: number
  origin: Origin
  validUntil: string | null
  feedback: 'useful' | 'wrong' | null
  confidence: 'unrated' | 'confirmed' | 'contested'
  expired: boolean
  stale?: boolean
  staleAfterDays?: number | null
  /** 1 just confirmed, 0 due for a check, null when it never asks. Absent on older servers. */
  freshnessRatio?: number | null
}

export type MemoryChange =
  | { action: 'correct'; text: string }
  | { action: 'validity'; validUntil: string | null }
  | { action: 'feedback'; feedback: Governance['feedback'] }
  | { action: 'forget' }

export type CheckCounts = { stale: number; soon: number }
export type SemanticStatus = 'off' | 'loading' | 'ready' | 'failed'
export const memoryEfforts = ['default', 'low', 'medium', 'high'] as const
export type MemoryEffort = (typeof memoryEfforts)[number]
export type MemoryModel = {
  id: string
  provider: string
  model: string
  recommended: boolean
  efforts: readonly MemoryEffort[]
}
export type MemoryModelSelection = { routeId: string; effort: MemoryEffort }
/** A key the person connected on a computer of theirs that the server reaches. */
export type MemoryConnection = {
  runtimeId: string
  label: string
  company: string
  online: boolean
  models: string[]
  /** What helps when the choice is automatic, and the model it stands in for. */
  model: string
  insteadOf?: string
  inUse?: boolean
}
/** `null` is Local. Nothing saved is automatic. */
export type MemoryChoice = MemoryModelSelection | { runtimeId: string; model: string } | null
export type Preferences = {
  revision: number
  paused: boolean
  reviewEnabled: boolean
  /** Older servers omit each unsupported preference. */
  captureEnabled?: boolean
  dreamingEnabled?: boolean
  memoryModels?: MemoryModel[]
  memoryConnections?: MemoryConnection[]
  memoryModel?: MemoryChoice
  lastDreamingReview?: { day: string; reviewedAt: string; suggestions: number; reviewed: number }
  ignoredSources: string[]
  temporaryTasks: string[]
  /** Search by meaning in the server that answered. Absent on older servers. */
  semantic?: { status: SemanticStatus }
  /** Days without confirmation before each type asks for a check. Absent on older servers. */
  shelfLife?: Record<'fact' | 'artifact' | 'episode', number>
  /** Your memories to check now or within 15 days. Absent on servers without the filters. */
  checks?: CheckCounts
}

type Toggle = { id: string; enabled: boolean }
export type PreferenceChange = {
  paused?: boolean
  reviewEnabled?: boolean
  captureEnabled?: boolean
  dreamingEnabled?: boolean
  dreamingTimeZone?: string
  memoryModel?: MemoryChoice | 'auto'
  ignoreSource?: Toggle
  temporaryTask?: Toggle
}

export type Proposal = {
  id: string
  kind: 'stale' | 'duplicate' | 'conflict' | 'correction' | 'recurring'
  revision: number
  memoryId: string
  otherId?: string
  evidence: string[]
  suggestedText?: string
}

export const kinds = [
  'note',
  'decision',
  'summary',
  'deadline',
  'responsibility',
  'pending',
] as const
export type NotebookState = 'active' | 'expired' | 'forgotten'
export type NotebookTarget = {
  scope: 'bot' | 'channel'
  sessionId: string
  title: string
  canWrite: boolean
}
export type NotebookInput = {
  kind: (typeof kinds)[number]
  text: string
  expiresAt?: string | null
}
export type NotebookItem = NotebookInput & {
  id: string
  version: number
  authorId: string
  origin: 'human' | 'bot'
  createdAt: string
  updatedAt: string
  expiresAt: string | null
  forgottenAt: string | null
  canManage: boolean
  share?: { audience: string; readers: number }
}

type RecordRef = { scope: 'personal' | 'team'; id: string }
type EntryRef = { sessionId: string; id: string; version: number }
export type Consultation = { sessionId: string; title: string; at: string; reviewed: boolean }
export type HistoryVersion = {
  revision: number
  text: string
  at: string
  origin: Origin
  consultations?: Consultation[]
}
export type CenterCommand =
  | { op: 'settings' }
  | { op: 'configure'; revision: number; change: PreferenceChange }
  | { op: 'reviews' }
  | { op: 'decide'; id: string; revision: number; action: 'accept' | 'dismiss' }
  | ({ op: 'history' } & RecordRef)
  | { op: 'reviewConsultation'; id: string; revision: number; sessionId: string }
  | ({ op: 'manage'; revision: number; change: MemoryChange } & RecordRef)
  | {
      op: 'batch'
      items: { id: string; revision: number }[]
      action: 'verify' | 'validity' | 'remove'
      validUntil?: string | null
    }
  | { op: 'targets' }
  | { op: 'entries'; sessionId: string; state: NotebookState; query?: string }
  | { op: 'add'; sessionId: string; input: NotebookInput }
  | ({ op: 'edit'; input: NotebookInput } & EntryRef)
  | ({ op: 'share'; audience: string } & EntryRef)
  | ({ op: 'remove'; purge: boolean } & EntryRef)
  | { op: 'takeHome'; sourceChannelId: string; messageId: string; targetBotSessionId: string }
  | { op: 'personalMessageTask'; sessionId: string }
  | { op: 'personalMessageDraft'; sessionId: string; messageId: string }
  | {
      op: 'rememberPersonalMessage'
      sessionId: string
      messageId: string
      fingerprint: string
      text: string
    }

type Results = {
  settings: Preferences
  configure: Preferences
  reviews: { items: Proposal[] }
  decide: { ok: true; outcome: 'archived' | 'corrected' | 'candidate' | 'dismissed' }
  history: { history: HistoryVersion[]; consultationsUnavailable?: true }
  reviewConsultation: { ok: true }
  manage: { ok: true }
  batch: { ok: true; done: number; conflicts: string[] }
  /** `takeHome` is absent on servers that cannot copy a channel post into a Bot notebook. */
  targets: { targets: NotebookTarget[]; takeHome?: boolean }
  entries: { items: NotebookItem[] }
  add: { item: NotebookItem }
  edit: { item: NotebookItem }
  share: { item: NotebookItem }
  remove: { ok: true }
  takeHome: { item: NotebookItem }
  personalMessageTask: { eligible: boolean }
  personalMessageDraft: { text: string; fingerprint: string }
  rememberPersonalMessage: { memoryId: string; existing: boolean }
}
export type CenterResult<C extends CenterCommand> = Results[C['op']]
