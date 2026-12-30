// Calendar events into the BERGA brief: one card per meeting, keyed by account and event id.
// A starting-soon alert sets the estimated start, a change voids it, and a cancellation leaves
// a marker that no reminder may overwrite, whichever of the two arrives first.
import { DAY, MINUTE } from './brief-policy'
import {
  briefSignals,
  consent,
  hasBriefCredential,
  meetingAgendaVersion,
  upsertSignal,
} from './brief-store'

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
      $unset: { startsAt: '', leads: '', dismissedIds: '', agenda: '' },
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
      $unset: { startsAt: '', leads: '', agenda: '' },
    },
  )
}

const validLead = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null

async function noteUnknownStart({ scope, key, now, existing, base, insert }: Meeting) {
  // Without the Trigger's lead the start is unknown: a short-lived card, never re-announced.
  if (existing?.kind === 'meeting') return
  await upsertSignal(
    scope,
    key,
    { kind: { $nin: ['meeting', 'meeting_canceled'] } },
    {
      $set: {
        ...base,
        kind: 'meeting',
        receivedAt: now,
        dismissedIds: [],
        expiresAt: new Date(now.getTime() + 15 * MINUTE),
      },
      $unset: { startsAt: '', leads: '', agenda: '' },
      ...insert,
    },
  )
}

async function noteStartingSoon(meeting: Meeting, lead: number) {
  const { scope, key, now, base, insert, existing } = meeting
  const startsAt = new Date(now.getTime() + lead * MINUTE)
  const previous = existing?.credentialId
  // A fresh alert on the same account can restore notices after reconnecting. Its old draft was
  // authorized under the previous connection, so the new connection must start a fresh version.
  const reconnect =
    existing?.agenda &&
    previous &&
    existing.connectedAccountId &&
    previous !== base.credentialId &&
    !(await hasBriefCredential(scope, existing.connectedAccountId, previous))
  const anchor =
    existing?.kind === 'meeting' && existing.startsAt
      ? { ...existing, startsAt: existing.startsAt }
      : null
  const same = {
    kind: 'meeting' as const,
    consentRevision: base.consentRevision,
    ...(reconnect ? { credentialId: { $ne: previous } } : {}),
    $or: [
      {
        startsAt: {
          $gte: new Date(startsAt.getTime() - SAME_START_MS),
          $lte: new Date(startsAt.getTime() + SAME_START_MS),
        },
      },
      // Delivery timing is just an estimate. Only a source change or expiry can displace an
      // active draft for this same event, even when the next alert reaches us several minutes late.
      ...(anchor
        ? [
            {
              startsAt: anchor.startsAt,
              receivedAt: anchor.receivedAt,
              'agenda.version': meetingAgendaVersion(anchor),
            },
          ]
        : []),
    ],
  }
  const confirm = () =>
    briefSignals().updateOne({ ...scope, key, ...same }, { $addToSet: { leads: lead }, $set: base })

  // The write also excludes a simultaneous confirmation, so neither alert can erase its draft.
  if ((await confirm()).matchedCount) return
  const announced = await upsertSignal(
    scope,
    key,
    { ...notCanceled, $nor: [same] },
    {
      $set: {
        ...base,
        kind: 'meeting',
        startsAt,
        leads: [lead],
        receivedAt: now,
        dismissedIds: [],
        expiresAt: new Date(startsAt.getTime() + 60 * MINUTE),
      },
      $unset: { agenda: '' },
      ...insert,
    },
  )

  if (!announced) await confirm()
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
