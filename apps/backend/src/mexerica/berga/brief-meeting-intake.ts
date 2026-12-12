// Calendar events into the BERGA brief: one card per meeting, keyed by account and event id.
// A starting-soon alert sets the estimated start, a change voids it, and a cancellation leaves
// a marker that no reminder may overwrite, whichever of the two arrives first.
import { DAY, MINUTE } from './brief-policy'
import { briefSignals, consent, upsertSignal } from './brief-store'

import type { BriefScope, BriefSignal } from './brief-store'
import type { AgentTrigger, ComposioTriggerBinding } from '@/lib/agent/trigger-db'
import type { ComposioTriggerEvent } from '@/lib/composio-triggers'
import type { Filter } from 'mongodb'

export type ComposioPayload = Record<string, string> & { event: ComposioTriggerEvent }

/** Alerts for the same meeting this close together confirm one start, not a new one. */
const SAME_START_MS = 2 * MINUTE

// Compare-and-set: no reminder overwrites a cancellation, whichever arrives first.
const notCanceled: Filter<BriefSignal> = { kind: { $ne: 'meeting_canceled' } }

type Meeting = {
  scope: BriefScope
  key: string
  now: Date
  existing: BriefSignal | null
  /** The fields every write of this event sets. */
  base: Partial<BriefSignal>
  insert: { $setOnInsert: Partial<BriefSignal> }
}

async function noteCanceled({ scope, key, now, base, insert }: Meeting) {
  // Kept as a marker for two days: a late alert of the canceled meeting stays silent.
  await upsertSignal(
    scope,
    key,
    {},
    {
      $set: {
        ...base,
        kind: 'meeting_canceled',
        receivedAt: now,
        expiresAt: new Date(now.getTime() + 2 * DAY),
      },
      $unset: { startsAt: '', leads: '', dismissedIds: '' },
      ...insert,
    },
  )
}

async function noteChanged({ scope, key, now, existing, base }: Meeting) {
  // A change voids the announced start; the next starting-soon alert announces the new one.
  if (existing?.kind !== 'meeting') return
  if (existing.startsAt && existing.startsAt <= now) return
  await briefSignals().updateOne(
    { ...scope, key, kind: 'meeting' },
    {
      $set: {
        ...base,
        kind: 'meeting_changed',
        receivedAt: now,
        dismissedIds: [],
        expiresAt: new Date(now.getTime() + 2 * 60 * MINUTE),
      },
      $unset: { startsAt: '', leads: '' },
    },
  )
}

const validLead = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null

async function noteUnknownStart({ scope, key, now, existing, base, insert }: Meeting) {
  // Without the Trigger's lead the start is unknown: a short-lived card, never re-announced.
  if (existing?.kind === 'meeting' && !existing.startsAt) return
  await upsertSignal(scope, key, notCanceled, {
    $set: {
      ...base,
      kind: 'meeting',
      receivedAt: now,
      dismissedIds: [],
      expiresAt: new Date(now.getTime() + 15 * MINUTE),
    },
    $unset: { startsAt: '', leads: '' },
    ...insert,
  })
}

async function noteStartingSoon(meeting: Meeting, lead: number) {
  const { scope, key, now, existing, base, insert } = meeting
  const startsAt = new Date(now.getTime() + lead * MINUTE)
  const known = existing?.kind === 'meeting' ? existing.startsAt : undefined

  if (known && Math.abs(known.getTime() - startsAt.getTime()) <= SAME_START_MS) {
    // The same start again: a redelivery, or another Trigger's lead (say 15 and then 4).
    await briefSignals().updateOne(
      { ...scope, key, kind: 'meeting', startsAt: known },
      { $addToSet: { leads: lead }, $set: base },
    )

    return
  }
  await upsertSignal(scope, key, notCanceled, {
    $set: {
      ...base,
      kind: 'meeting',
      startsAt,
      leads: [lead],
      receivedAt: now,
      dismissedIds: [],
      expiresAt: new Date(startsAt.getTime() + 60 * MINUTE),
    },
    ...insert,
  })
}

export async function noteMeeting(
  scope: BriefScope,
  trigger: AgentTrigger,
  binding: ComposioTriggerBinding,
  payload: ComposioPayload,
  now: Date,
): Promise<void> {
  const eventId = payload.event_id

  if (!eventId) return
  const key = `cal:${binding.connectedAccountId}:${eventId}`
  const allowed = await consent(scope, 'calendar', key, now)

  if (!allowed) return
  const meeting: Meeting = {
    scope,
    key,
    now,
    existing: await briefSignals().findOne({ ...scope, key }),
    base: {
      consentRevision: allowed.revision,
      triggerId: String(trigger._id),
      connectedAccountId: binding.connectedAccountId,
      credentialId: binding.credentialId,
      ...(trigger.targetSessionId ? { sessionId: trigger.targetSessionId } : {}),
      updatedAt: now,
    },
    insert: { $setOnInsert: { ...scope, key, source: 'calendar' } },
  }

  if (payload.event === 'google-calendar.event_canceled') {
    await noteCanceled(meeting)

    return
  }
  if (meeting.existing?.kind === 'meeting_canceled') return
  if (payload.event === 'google-calendar.event_updated') {
    await noteChanged(meeting)

    return
  }
  if (payload.event !== 'google-calendar.event_starting_soon') return
  const lead = validLead(binding.config.minutesBeforeStart)

  await (lead === null ? noteUnknownStart(meeting) : noteStartingSoon(meeting, lead))
}
