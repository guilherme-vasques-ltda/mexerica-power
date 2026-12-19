// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const IMPROVE_TRACKS = ['workflow', 'domain'] as const
export const IMPROVE_TARGETS = ['skill', 'bot_instructions', 'keep_base'] as const
export const IMPROVE_STATUSES = ['pending', 'approved', 'rejected', 'kept_base'] as const
export const IMPROVE_SECURITY_STATUSES = ['pass', 'blocked', 'review', 'incomplete'] as const

export const BOT_INSTRUCTIONS_MAX_GROWTH = 300
export const BOT_INSTRUCTIONS_WARN_TOTAL = 4_000
export const IMPROVE_MAX_TEXT = 16_000
export const IMPROVE_MAX_TITLE = 120
export const IMPROVE_MAX_RATIONALE = 1_000
export const IMPROVE_MAX_EVIDENCE = 1_000

export type ImproveTrack = (typeof IMPROVE_TRACKS)[number]
export type ImproveTarget = (typeof IMPROVE_TARGETS)[number]
export type ImproveStatus = (typeof IMPROVE_STATUSES)[number]
export type ImproveSecurityStatus = (typeof IMPROVE_SECURITY_STATUSES)[number]

export type ImproveDiffLine = {
  kind: 'context' | 'add' | 'remove'
  text: string
}

export type ImproveDiff = {
  lines: ImproveDiffLine[]
  truncated: boolean
}

export type ImproveDraftStats = {
  beforeChars: number
  afterChars: number
  charDelta: number
  addedLines: number
  removedLines: number
  bloatWarning: boolean
}

export type ImproveDraftView = {
  id: string
  sourceSessionId: string
  revision: number
  track: ImproveTrack
  target: ImproveTarget
  status: ImproveStatus
  title: string
  rationale: string
  evidence: string
  currentText: string
  proposedText: string
  diff: ImproveDiff
  stats: ImproveDraftStats
  bloatWarning: boolean
  recommendSkill: boolean
  securityStatus: ImproveSecurityStatus
  securityReason: string | null
  advisories: string[]
  contentDigest: string
  createdAt: string
  decidedAt: string | null
}

export type ImproveScope = {
  teamId: string
  userId: string
  sessionId: string
}

export type ImproveDraftCreate = {
  track: ImproveTrack
  target: ImproveTarget
  title: string
  rationale: string
  evidence: string
  currentText: string
  proposedText: string
}

export type ImproveDraftDecide = {
  id: string
  decision: 'approve' | 'reject'
  revision: number
  contentDigest: string
}

export type ImproveDraftOp =
  | { kind: 'list' }
  | { kind: 'get'; id: string }
  | ({ kind: 'create' } & ImproveDraftCreate)
  | ({ kind: 'decide' } & ImproveDraftDecide)

export type ImproveDraftResult =
  | ImproveDraftView[]
  | ImproveDraftView
  | 'unavailable'
  | 'retry'
  | 'conflict'
  | 'security_blocked'
  | null

export type ImproveDraftArgs = [scope: ImproveScope, op: ImproveDraftOp]
export type ImproveDraftRequest = (...args: ImproveDraftArgs) => Promise<ImproveDraftResult>

const DIFF_KINDS = new Set(['context', 'add', 'remove'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isValidDiff(value: unknown): value is ImproveDiff {
  if (!isRecord(value) || typeof value.truncated !== 'boolean' || !Array.isArray(value.lines))
    return false

  return value.lines.every(
    (line) => isRecord(line) && DIFF_KINDS.has(String(line.kind)) && typeof line.text === 'string',
  )
}

function isValidStats(value: unknown): value is ImproveDraftStats {
  if (!isRecord(value)) return false

  return (
    typeof value.beforeChars === 'number' &&
    typeof value.afterChars === 'number' &&
    typeof value.charDelta === 'number' &&
    typeof value.addedLines === 'number' &&
    typeof value.removedLines === 'number' &&
    typeof value.bloatWarning === 'boolean'
  )
}

function isOneOf<const T extends readonly string[]>(list: T, value: unknown): value is T[number] {
  return typeof value === 'string' && list.includes(value)
}

function hasValidTextFields(draft: Record<string, unknown>): boolean {
  return (
    typeof draft.title === 'string' &&
    typeof draft.rationale === 'string' &&
    typeof draft.evidence === 'string' &&
    typeof draft.currentText === 'string' &&
    typeof draft.proposedText === 'string' &&
    typeof draft.contentDigest === 'string' &&
    typeof draft.createdAt === 'string'
  )
}

function hasValidSecurityAndMeta(draft: Record<string, unknown>): boolean {
  return (
    typeof draft.bloatWarning === 'boolean' &&
    typeof draft.recommendSkill === 'boolean' &&
    isOneOf(IMPROVE_SECURITY_STATUSES, draft.securityStatus) &&
    (draft.securityReason === null || typeof draft.securityReason === 'string') &&
    Array.isArray(draft.advisories) &&
    draft.advisories.every((item) => typeof item === 'string') &&
    (draft.decidedAt === null || typeof draft.decidedAt === 'string')
  )
}

export function readImproveDraft(value: unknown): ImproveDraftView | null {
  if (!isRecord(value)) return null
  const validCore =
    typeof value.id === 'string' &&
    Boolean(value.id) &&
    typeof value.sourceSessionId === 'string' &&
    typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 1 &&
    isOneOf(IMPROVE_TRACKS, value.track) &&
    isOneOf(IMPROVE_TARGETS, value.target) &&
    isOneOf(IMPROVE_STATUSES, value.status)

  if (
    !validCore ||
    !hasValidTextFields(value) ||
    !isValidDiff(value.diff) ||
    !isValidStats(value.stats) ||
    !hasValidSecurityAndMeta(value)
  ) {
    return null
  }

  return value as unknown as ImproveDraftView
}

export function readImproveDraftEnvelope(value: unknown): ImproveDraftView | null {
  if (!isRecord(value) || value.version !== 1) return null

  return readImproveDraft(value.draft)
}

export function readImproveDraftList(value: unknown): ImproveDraftView[] | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.drafts)) return null
  const items: ImproveDraftView[] = []

  for (const entry of value.drafts) {
    const parsed = readImproveDraft(entry)

    if (!parsed) return null
    items.push(parsed)
  }

  return items
}

export function formatCharDelta(delta: number): string {
  return delta > 0 ? `+${String(delta)}` : String(delta)
}
