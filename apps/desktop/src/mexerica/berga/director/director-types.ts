// The Director mode's contract with the server (MEP-993): the window's view, its log and lessons.

export const DIRECTOR_DECISIONS = ['gemini', 'jev'] as const
export type DirectorDecision = (typeof DIRECTOR_DECISIONS)[number]
export const DECISION_ROUTES = [
  ...DIRECTOR_DECISIONS,
  'openrouter-gemini',
  'openrouter-jev',
  'vercel-gemini',
  'vercel-jev',
] as const
export type DecisionConnection = {
  id: string
  route: (typeof DECISION_ROUTES)[number]
  label: string
}
export type PersonalModels = { runtimeId: string; label: string; models: string[] }
export const DECISION_ID = /^[a-f0-9]{64}$/u
export const RUNTIME_ID = /^local_[\w-]{1,394}$/u
export const DIRECTOR_MODES = ['off', 'learning', 'autonomous'] as const
export type DirectorMode = (typeof DIRECTOR_MODES)[number]

/** Effort levels the Director may use: never max or ultra. */
export const DIRECTOR_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const
export type DirectorEffort = (typeof DIRECTOR_EFFORTS)[number]

/** Engines a Director model names besides BERGA's own; a runtime agent or the Mexerica AI. */
export const DIRECTOR_ENGINES = [
  'mexerica-ai',
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'opencode',
  'mexerica-engine',
  'hermes',
  'dsh',
  'pi',
  'cursor',
  'codebuddy',
  'minimax',
  'custom',
] as const
export type DirectorEngine = (typeof DIRECTOR_ENGINES)[number]

export type DirectorModel =
  | { engine: 'berga' }
  | { engine: DirectorEngine; model?: string; effort?: DirectorEffort; runtimeId?: string }

export type DirectorFocus =
  | { kind: 'all' }
  | { kind: 'pinned'; sessionIds: string[] }
  | { kind: 'projects'; projectIds: string[] }

export const DIRECTOR_LIMIT_GUARDS = ['auto', '80', '90', 'off'] as const
export type DirectorLimitGuard = (typeof DIRECTOR_LIMIT_GUARDS)[number]

export const DIRECTOR_OUTCOMES = [
  'nothing_new',
  'summarized',
  'proposed',
  'skipped',
  'failed',
] as const
export type DirectorOutcome = (typeof DIRECTOR_OUTCOMES)[number]

export const DIRECTOR_VERDICTS = ['unblocked', 'needs_you', 'finished', 'skipped'] as const
export type DirectorVerdict = (typeof DIRECTOR_VERDICTS)[number]

export const DIRECTOR_INTERVALS = [5, 10, 15, 30, 60, 120, 360] as const
export const DIRECTOR_LIMITS = {
  interval: { min: 5, max: 1440, fallback: 60 },
  modelWakes: { min: 1, max: 48, fallback: 12 },
  notices: { min: 0, max: 10, fallback: 3 },
  compaction: { min: 30, max: 95, fallback: 50 },
  models: 4,
  role: 4000,
  wakeMessage: 500,
  lessons: 30,
  lessonText: 2000,
  lessonEvidence: 500,
} as const
export const DIRECTOR_COMPACTION_STEPS = [30, 50, 70, 85] as const

export type DirectorStatus = {
  lastWakeAt?: string
  nextWakeAt?: string
  lastSkipReason?: string
  lastOutcome?: DirectorOutcome
  modelWakesToday?: number
  noticesToday?: number
  tokensThisWeek: number
  lessons: number
}

export type DirectorView = {
  revision: number
  mode: DirectorMode
  autonomousReady: boolean
  autonomousBlockedReason?: 'disabled' | 'paused' | 'needs_auto_replies'
  intervalMinutes: number
  dailyModelWakeLimit: number
  dailyNoticeLimit: number
  managedModels?: boolean
  models: DirectorModel[]
  personalModels?: PersonalModels[]
  decisionConnections?: DecisionConnection[]
  decisionConnection?: string
  decisionModel?: DirectorDecision
  decisionModels?: DirectorDecision[]
  focus: DirectorFocus
  offerOpenChat: boolean
  role: string
  roleIsDefault: boolean
  wakeMessage: string
  wakeMessageIsDefault: boolean
  compactionPercent: number
  limitGuard: DirectorLimitGuard
  status: DirectorStatus
}

/** What a save may change; `null` puts the role or the wake message back to the default. */
export type DirectorSettingsPatch = {
  revision: number
  mode?: DirectorMode
  intervalMinutes?: number
  dailyModelWakeLimit?: number
  dailyNoticeLimit?: number
  models?: DirectorModel[]
  decisionConnection?: string | null
  decisionModel?: DirectorDecision | null
  focus?: DirectorFocus
  offerOpenChat?: boolean
  role?: string | null
  wakeMessage?: string | null
  compactionPercent?: number
  limitGuard?: DirectorLimitGuard
  locale?: string
}

export type DirectorLogEntry = {
  id: string
  at: string
  kind: 'wake' | 'settings' | 'lesson' | 'reset'
  via?: 'window' | 'chat' | 'schedule'
  outcome?: DirectorOutcome
  looked: number
  classificationCalls?: number
  decisionChecks?: number
  items: DirectorBriefLine[]
  note?: string
}

export const DIRECTOR_LESSON_SCOPES = ['task', 'project', 'general'] as const
export type DirectorLessonScope = (typeof DIRECTOR_LESSON_SCOPES)[number]

export const DIRECTOR_LESSON_CONFIDENCES = ['high', 'medium', 'low'] as const
export type DirectorLessonConfidence = (typeof DIRECTOR_LESSON_CONFIDENCES)[number]

export type DirectorLessonInput = {
  scope: DirectorLessonScope
  sessionId?: string
  projectId?: string
  words: string
  meaning: string
  evidence?: string
  confidence?: DirectorLessonConfidence
  confounded?: boolean
}

export type DirectorLesson = DirectorLessonInput & {
  id: string
  createdAt: string
  updatedAt: string
  via: 'window' | 'chat'
}

export type DirectorLessonPatch = Omit<
  Partial<DirectorLessonInput>,
  'evidence' | 'confidence' | 'confounded'
> & {
  evidence?: string | null
  confidence?: DirectorLessonConfidence | null
  confounded?: boolean | null
}

export type DirectorOperation =
  | { kind: 'director' }
  | { kind: 'directorSetSettings'; settings: DirectorSettingsPatch }
  | { kind: 'directorWake'; wake: 'now' | 'sweep'; locale?: string }
  | { kind: 'directorReset' }
  | { kind: 'directorLog' }
  | { kind: 'directorLessons' }
  | { kind: 'directorAddLesson'; lesson: DirectorLessonInput }
  | { kind: 'directorEditLesson'; id: string; lesson: DirectorLessonPatch }
  | { kind: 'directorRemoveLesson'; id: string }

/** The brief's Director summary: up to five Tasks the last wake looked at. */
export type DirectorBriefLine = {
  sessionId: string
  title: string
  verdict: DirectorVerdict
  reason: string
}
