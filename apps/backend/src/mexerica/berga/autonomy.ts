import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { autonomyContext } from './autonomy-context'
import {
  criterionId,
  digest,
  LIMITS,
  owner,
  remainingStatus,
  rules,
  SAMPLES,
  WINDOW,
} from './autonomy-store'

import type { Criterion, Rule } from './autonomy-store'

export type { BergaRead, BergaHandoff } from './autonomy-store'

type Snapshot = NonNullable<Awaited<ReturnType<typeof autonomyContext>>>

function observation(
  input: Criterion,
  snapshot: Snapshot,
  previous: Rule | null,
  { key, accepted }: { key: string; accepted: boolean },
  now: Date,
): Rule {
  const activeSamples =
    previous?.fingerprint === snapshot.fingerprint &&
    ['learning', 'suggested'].includes(previous.status)
      ? previous.approvedAt.filter((at) => at.getTime() > now.getTime() - WINDOW)
      : []
  const approvedAt = accepted ? [...activeSamples, now].slice(-SAMPLES) : []
  const suggest = approvedAt.length === SAMPLES
  const details =
    input.kind === 'read'
      ? { tool: input.tool }
      : {
          botId: input.botId,
          originChannelId: input.originChannelId,
          ...(suggest ? { example: { title: input.title, prompt: input.prompt } } : {}),
        }

  return {
    ...owner(input),
    ...snapshot,
    ...details,
    _id: criterionId(input),
    originSessionId: input.originSessionId,
    kind: input.kind,
    status: suggest ? 'suggested' : 'learning',
    revision: (previous?.revision ?? now.getTime()) + 1,
    approvedAt,
    seen: [...(previous?.seen ?? []), key].slice(-64),
    usedEvents: [],
    uses: 0,
    updatedAt: now,
    purgeAt: new Date(now.getTime() + WINDOW),
  }
}

async function declineActive(previous: Rule, key: string, now: Date) {
  const stopped = await rules().updateOne(
    { _id: previous._id, revision: previous.revision },
    {
      $set: {
        status: 'revoked',
        updatedAt: now,
        approvedAt: [],
        seen: [...previous.seen, key].slice(-64),
      },
      $inc: { revision: 1 },
      $unset: { example: '' },
    },
  )

  return stopped.modifiedCount === 1
}

async function replaceObservation(next: Rule, previous: Rule | null) {
  try {
    const changed = await rules().replaceOne(
      { _id: next._id, revision: previous?.revision ?? 0 },
      next,
      { upsert: !previous },
    )

    return Boolean(changed.modifiedCount || changed.upsertedCount)
  } catch (error) {
    if (isDuplicateKey(error)) return false
    throw error
  }
}

// Only server-verified human outcomes enter this path. Retrying a delivery
// cannot turn one answer into a streak. A refusal also stops a live grant.
export async function learnAutonomy(input: Criterion, eventId: string, accepted: boolean) {
  if (!eventId) return
  const snapshot = await autonomyContext(input)
  const filter = { ...owner(input), _id: criterionId(input) }
  const key = digest([eventId])

  if (!snapshot) return
  for (let attempt = 0; attempt < 12; attempt++) {
    const previous = await rules().findOne(filter)
    const now = new Date()

    if (previous?.seen.includes(key)) return
    if (
      previous?.fingerprint === snapshot.fingerprint &&
      remainingStatus(previous, now) === 'active'
    ) {
      if (accepted || (await declineActive(previous, key, now))) return
    } else {
      const next = observation(input, snapshot, previous, { key, accepted }, now)

      if (await replaceObservation(next, previous)) return
    }
  }
}

export async function pauseChanged(rule: Rule, now: Date) {
  await rules().updateOne(
    { _id: rule._id, revision: rule.revision },
    {
      $set: { status: 'paused', updatedAt: now, approvedAt: [] },
      $inc: { revision: 1 },
      $unset: { example: '' },
    },
  )
}

// The conditional write is the authorization point. Revoke and the final two
// concurrent uses cannot all win. A duplicate operation never gets another grant.
export async function useAutonomy(
  input: Criterion,
  eventId: string,
  issuedAt?: Date,
): Promise<boolean> {
  if (!eventId) return false
  const filter = { ...owner(input), _id: criterionId(input) }
  const rule = await rules().findOne({ ...filter, status: 'active' })

  if (!rule?.activatedAt || (issuedAt && issuedAt <= rule.activatedAt)) return false
  const snapshot = await autonomyContext(input)
  const now = new Date()

  if (remainingStatus(rule, now) !== 'active') return false
  if (snapshot?.fingerprint !== rule.fingerprint) {
    await pauseChanged(rule, now)

    return false
  }
  const event = digest([eventId])
  const result = await rules().updateOne(
    {
      ...filter,
      status: 'active',
      activatedAt: rule.activatedAt,
      expiresAt: { $gt: now },
      fingerprint: rule.fingerprint,
      uses: { $lt: LIMITS.maxUses },
      seen: { $ne: event },
      usedEvents: { $ne: event },
    },
    {
      $inc: { uses: 1 },
      $push: { usedEvents: event },
      $set: { lastUsedAt: now, updatedAt: now },
    },
  )

  return result.modifiedCount === 1
}
