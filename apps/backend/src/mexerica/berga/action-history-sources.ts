// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What Bots did for the person, read from the records each part already keeps: the replies to
// stalled tasks, the steps handed to Bots and the receipts of outside services. Nothing is stored here.
import { mongoStore } from '../plugins/store'

import { autopilotAudit } from './autopilot-audit'
import { bergaRequests } from './dispatch-store'
import { proposals } from './proposal-store'

import type { AutopilotAuditDoc } from './autopilot-audit'
import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { Scope } from './proposal-store'
import type { AloneKind } from '../act-alone/kinds'
import type { Change } from '../personal-areas-tools/run-shared'
import type { RecordPlan, Step } from '../plugins/contract'

export const HISTORY_KINDS = ['reply', 'delegation', 'plugin', 'change'] as const
export type HistoryKind = (typeof HISTORY_KINDS)[number]

/** `done` only when the record itself confirms it; an unclear end is `unconfirmed` or `review`. */
export type HistoryOutcome =
  | 'done'
  | 'review'
  | 'unconfirmed'
  | 'running'
  | 'waiting'
  | 'incomplete'
  | 'handoff_needed'
  | 'blocked'
  | 'failed'
  | 'refused'
  | 'declined'
  | 'stopped'
  | 'skipped'
  | 'undone'

export type HistoryEntry = {
  id: string
  at: Date
  kind: HistoryKind
  /** The Bot that acted; absent when it was Berga herself. */
  botId?: string
  title: string
  outcome: HistoryOutcome
  /** Who let it happen; absent when the record no longer says. */
  approval?: 'person' | 'rule' | 'chat'
  /** The reply log's own code, which the app already names. */
  detail?: string
  action?: 'followUp' | 'stop'
  service?: string
  project?: string
  sessionId?: string
  /** For a `change`: what it was about, what it replaced and the id that undoes it. */
  subject?: AloneKind
  changes?: Change[]
  undoId?: string
}

export type HistoryQuery = {
  since: Date
  before?: { at: Date; id: string }
  botId?: string
  limit: number
}

export type Source = (scope: Scope, query: HistoryQuery) => Promise<HistoryEntry[]>

const TITLE_CHARS = 160
/** More receipts than a person can create in the seven days they are kept. */
const MAX_PLANS = 500
/** A proposal's id, which a request started from it carries as its turn key. */
const PROPOSAL_ID = /^[a-f0-9]{64}$/u

const firstLine = (text: string) => {
  const line = text.trim().split('\n', 1)[0]!.trim()

  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1)}…` : line
}

export const olderThan = (before: HistoryQuery['before']) =>
  before
    ? [
        {
          $match: {
            $or: [{ at: { $lt: before.at } }, { at: before.at, key: { $lt: before.id } }],
          },
        },
      ]
    : []

export const newestFirst = (a: HistoryEntry, b: HistoryEntry) =>
  b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

function replyOutcome(outcome: AutopilotAuditDoc['outcome']): HistoryOutcome {
  if (outcome === 'sent_assisted' || outcome === 'sent_auto') return 'done'
  if (outcome === 'timed_out') return 'unconfirmed'

  return outcome === 'failed_delivery' ? 'failed' : 'refused'
}

/** Berga's replies to stalled tasks. The same result tried again for one proposal is one line. */
export const replies: Source = async ({ teamId, userId }, { since, before, limit }) => {
  const rows = await autopilotAudit()
    .aggregate<AutopilotAuditDoc & { key: string }>([
      {
        $match: {
          teamId,
          userId,
          event: { $exists: false },
          createdAt: { $gte: since },
          purgeAt: { $gt: new Date() },
        },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $group: {
          _id: { proposal: '$proposalId', outcome: '$outcome' },
          latest: { $first: '$$ROOT' },
        },
      },
      { $replaceRoot: { newRoot: '$latest' } },
      { $set: { at: '$createdAt', key: { $concat: ['reply:', '$_id'] } } },
      ...olderThan(before),
      { $sort: { at: -1, key: -1 } },
      { $limit: limit },
    ])
    .toArray()

  return rows.map((row) => ({
    id: row.key,
    at: row.createdAt,
    kind: 'reply',
    title: row.taskTitle,
    outcome: replyOutcome(row.outcome),
    approval: row.mode === 'auto' ? 'rule' : 'person',
    detail: row.outcome,
    sessionId: row.sessionId,
  }))
}

function stepOutcome(step: Pick<StoredStep, 'status' | 'outcome'>): HistoryOutcome {
  switch (step.status) {
    case 'ready':
      return 'review'
    case 'pending':
    case 'starting':
      return 'running'
    case 'blocked':
      return step.outcome && step.outcome.kind !== 'done' ? step.outcome.kind : 'blocked'
    case 'running':
    case 'waiting':
    case 'done':
    case 'failed':
    case 'stopped':
    case 'skipped':
      return step.status
  }
}

/** How each request began: a proposal the person or a rule answered, or Berga's own chat. */
async function approvals({ teamId, userId }: Scope, turnKeys: string[]) {
  const ids = [...new Set(turnKeys.filter((key) => PROPOSAL_ID.test(key)))]
  const rows = ids.length
    ? await proposals()
        .find({ _id: { $in: ids }, teamId, userId }, { projection: { automatic: 1 } })
        .toArray()
    : []
  const known = new Map(rows.map((row) => [row._id, row.automatic ? 'rule' : 'person'] as const))

  return (turnKey: string) => (PROPOSAL_ID.test(turnKey) ? known.get(turnKey) : ('chat' as const))
}

type StepRow = Pick<BergaRequestDoc, 'turnKey'> & {
  key: string
  at: Date
  step: Pick<StoredStep, 'botId' | 'title' | 'status' | 'outcome' | 'prepared' | 'sessionId'>
}

/** Each step handed to a Bot, at the time it ended or, still open, began. */
export const delegations: Source = async (scope, { since, before, botId, limit }) => {
  const { teamId, userId } = scope
  const rows = await bergaRequests()
    .aggregate<StepRow>([
      { $match: { userId, teamId, updatedAt: { $gte: since } } },
      { $unwind: '$steps' },
      {
        $match: { 'steps.status': { $ne: 'pending' }, ...(botId ? { 'steps.botId': botId } : {}) },
      },
      {
        $project: {
          _id: 0,
          turnKey: 1,
          key: { $concat: ['delegation:', '$_id', ':', { $toString: '$steps.index' }] },
          at: { $ifNull: ['$steps.finishedAt', '$steps.startedAt', '$updatedAt'] },
          'step.botId': '$steps.botId',
          'step.title': '$steps.title',
          'step.status': '$steps.status',
          'step.outcome.kind': '$steps.outcome.kind',
          'step.prepared': '$steps.prepared',
          'step.sessionId': '$steps.sessionId',
        },
      },
      { $match: { at: { $gte: since } } },
      ...olderThan(before),
      { $sort: { at: -1, key: -1 } },
      { $limit: limit },
    ])
    .toArray()
  const approvalOf = await approvals(
    scope,
    rows.map((row) => row.turnKey),
  )

  return rows.map(({ key, at, turnKey, step }) => {
    const approval = approvalOf(turnKey)

    return {
      id: key,
      at,
      kind: 'delegation',
      botId: step.botId,
      title: step.title,
      outcome: stepOutcome(step.outcome?.kind ? step : { status: step.status }),
      ...(approval ? { approval } : {}),
      ...(step.prepared ? { sessionId: step.sessionId } : {}),
    }
  })
}

function receiptOutcome(plan: RecordPlan, step: Step): HistoryOutcome {
  switch (step.status) {
    case 'completed':
      return 'done'
    case 'unknown':
      return 'unconfirmed'
    case 'cancelled':
      if (!plan.approvedAt) return 'declined'

      // Access lost after it was sent: the work may go on at the service.
      return step.remote?.id ? 'unconfirmed' : 'refused'
    case 'draft':
    case 'queued':
    case 'sending':
      return 'running'
    case 'running':
    case 'waiting':
    case 'failed':
    case 'stopped':
      return step.status
  }
}

/** What was sent to outside services. A draft still waiting for the person did nothing yet. */
export const receipts: Source = async (scope, { since, before, botId, limit }) => {
  const plans = await mongoStore.plans(scope, botId, MAX_PLANS)
  const entries = plans
    .filter((plan) => plan.state !== 'draft')
    .flatMap((plan) =>
      plan.steps.map((step, index): HistoryEntry => {
        const service = step.destination === 'local' ? undefined : step.label.split(' · ', 1)[0]

        return {
          id: `plugin:${plan.id}:${String(index)}`,
          at: new Date(plan.approvedAt ?? plan.createdAt),
          kind: 'plugin',
          botId: plan.botId,
          title: plan.action === 'stop' ? '' : firstLine(step.prompt),
          outcome: receiptOutcome(plan, step),
          ...(plan.approvedAt ? { approval: plan.sentByRule ? 'rule' : 'person' } : {}),
          ...(plan.action ? { action: plan.action } : {}),
          ...(service ? { service } : {}),
          project: plan.project,
          sessionId: plan.sessionId,
        }
      }),
    )

  return entries
    .filter(
      (entry) =>
        entry.at >= since &&
        (!before ||
          entry.at < before.at ||
          (entry.at.getTime() === before.at.getTime() && entry.id < before.id)),
    )
    .sort(newestFirst)
    .slice(0, limit)
}
