import { AppError } from '@/lib/errors'

import { pauseChanged } from './autonomy'
import { autonomyContext } from './autonomy-context'
import { LIMITS, owner, remainingStatus, rules, SAMPLES, WINDOW } from './autonomy-store'

import type { Rule } from './autonomy-store'
import type { Scope } from './proposal-store'

type Answer = { revision: number; decision: 'enable' | 'dismiss' | 'revoke' }
const stale = () =>
  new AppError(
    409,
    'berga_autonomy_changed',
    'The rule changed. Refresh the tower before deciding.',
  )

async function checkSuggestion(rule: Rule) {
  if (rule.approvedAt.length !== SAMPLES || (rule.kind === 'handoff' && !rule.example))
    throw stale()
  const current = await autonomyContext(rule)

  if (current?.fingerprint !== rule.fingerprint) {
    await pauseChanged(rule, new Date())
    throw stale()
  }
}

/** Called only by the authenticated member route. There is no agent operation for grants. */
export async function answerAutonomy(scope: Scope, id: string, answer: Answer) {
  const filter = { ...owner(scope), _id: id }
  const rule = await rules().findOne(filter)

  if (!rule) throw new AppError(404, 'berga_autonomy_missing', 'Rule unavailable.')
  if (rule.revision !== answer.revision) throw stale()
  const enabling = answer.decision === 'enable'
  const revoking = answer.decision === 'revoke'

  if (enabling && rule.status === 'suggested') await checkSuggestion(rule)
  const now = new Date()

  if (remainingStatus(rule, now) !== (revoking ? 'active' : 'suggested')) throw stale()
  const expiresAt = new Date(now.getTime() + WINDOW)
  const changed = await rules().updateOne(
    { ...filter, status: rule.status, revision: answer.revision },
    enabling
      ? {
          $inc: { revision: 1 },
          $set: {
            status: 'active',
            activatedAt: now,
            expiresAt,
            uses: 0,
            usedEvents: [],
            updatedAt: now,
            purgeAt: new Date(expiresAt.getTime() + WINDOW),
          },
        }
      : {
          $inc: { revision: 1 },
          $set: {
            status: revoking ? 'revoked' : 'learning',
            approvedAt: [],
            updatedAt: now,
            purgeAt: expiresAt,
          },
          $unset: { example: '' },
        },
  )

  if (changed.modifiedCount !== 1) throw stale()

  return { ok: true }
}

function learningView(rule: Rule, now: Date) {
  return {
    id: rule._id,
    kind: rule.kind,
    origin: rule.origin,
    originSessionId: rule.originSessionId,
    target: rule.target,
    tool: rule.tool,
    approvedAt: rule.approvedAt
      .filter((at) => at.getTime() > now.getTime() - WINDOW)
      .map((at) => at.toISOString()),
    changedAt: rule.updatedAt.toISOString(),
  }
}

function view(rule: Rule, now: Date) {
  const status = remainingStatus(rule, now)
  const text = status === 'active' || status === 'suggested' ? rule.example : undefined

  return {
    id: rule._id,
    revision: rule.revision,
    status,
    kind: rule.kind,
    origin: rule.origin,
    originSessionId: rule.originSessionId,
    target: rule.target,
    ...text,
    tool: rule.tool,
    approvedAt: rule.approvedAt.map((at) => at.toISOString()),
    activatedAt: rule.activatedAt?.toISOString(),
    expiresAt: rule.expiresAt?.toISOString(),
    uses: rule.uses,
    lastUsedAt: rule.lastUsedAt?.toISOString(),
    lastRequestId: rule.lastRequestId,
    // A use also moves `updatedAt`, so only a state that no use can reach reports it.
    ...(status === 'paused' || status === 'revoked'
      ? { changedAt: rule.updatedAt.toISOString() }
      : {}),
  }
}

export async function listAutonomy(scope: Scope) {
  const now = new Date()
  const filter = { ...owner(scope), purgeAt: { $gt: now } }
  const [live, history, learning, originIds] = await Promise.all([
    rules()
      .find({ ...filter, status: { $in: ['active', 'suggested'] } })
      .sort({ updatedAt: -1 })
      .toArray(),
    rules()
      .find({ ...filter, status: { $in: ['revoked', 'paused'] } })
      .sort({ updatedAt: -1 })
      .limit(10)
      .toArray(),
    rules()
      .find({ ...filter, status: 'learning' })
      .sort({ updatedAt: -1 })
      .limit(50)
      .toArray(),
    // Every Bot with a record, even one the limits above leave out.
    rules().distinct('originSessionId', filter),
  ])
  const latest = new Map<string, Rule>()

  // An answer between these reads can return one record twice; its newest revision wins.
  for (const row of [...live, ...history, ...learning]) {
    const known = latest.get(row._id)

    if (!known || known.revision < row.revision) latest.set(row._id, row)
  }
  const shown = [...latest.values()]
  const isLearning = (row: Rule) => remainingStatus(row, now) === 'learning'

  return {
    ...LIMITS,
    rules: shown.filter((row) => !isLearning(row)).map((row) => view(row, now)),
    learning: shown
      .filter(isLearning)
      .slice(0, 50)
      .map((row) => learningView(row, now)),
    originIds,
  }
}

export async function hasSuggestion(scope: Scope) {
  const row = await rules().findOne(
    {
      ...owner(scope),
      status: 'suggested',
      'approvedAt.0': { $gt: new Date(Date.now() - WINDOW) },
    },
    { projection: { _id: 1 } },
  )

  return Boolean(row)
}
