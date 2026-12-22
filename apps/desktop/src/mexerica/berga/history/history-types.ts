// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What was done in the person's name, as the server's read-only history lists it.

export const HISTORY_KINDS = ['reply', 'delegation', 'plugin'] as const
export type HistoryKind = (typeof HISTORY_KINDS)[number]

export const HISTORY_OUTCOMES = [
  'done',
  'review',
  'unconfirmed',
  'running',
  'waiting',
  'incomplete',
  'handoff_needed',
  'blocked',
  'failed',
  'refused',
  'declined',
  'stopped',
  'skipped',
] as const
export type HistoryOutcome = (typeof HISTORY_OUTCOMES)[number]

export type HistoryApproval = 'person' | 'rule' | 'chat'

export type HistoryEntry = {
  id: string
  at: string
  kind: HistoryKind
  outcome: HistoryOutcome
  title: string
  botId?: string
  botName?: string
  approval?: HistoryApproval
  detail?: string
  action?: string
  service?: string
  project?: string
  sessionId?: string
}

export type HistoryPage = {
  entries: HistoryEntry[]
  nextCursor: string | null
  /** Records the server could not read now. */
  unavailable: HistoryKind[]
  bots: { botId: string; name: string }[]
  retentionDays: { reply?: number; plugin?: number }
}

/** The Bot filter's value for what Berga did herself. */
export const HISTORY_BERGA = 'berga'

export type HistoryFilter = { since: string; bot?: string; kind?: HistoryKind }
export type HistoryOperation = { kind: 'history'; filter: HistoryFilter; cursor?: string }
