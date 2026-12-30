// Storage of the BERGA brief: one preferences document and a few signals per person and team.
// A signal keeps ids only (trigger, account, event, message, session, resource), never a
// subject, sender or body from an event. What it shows is checked against the source each time.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { personalCredentials } from '@/models'

import { DEFAULT_PREFERENCES } from './brief-policy'

import type { BriefAnswer, BriefLearning } from './brief-learning'
import type { BriefPreferences, BriefSource, MailCategory } from './brief-policy'
import type { Filter, UpdateFilter } from 'mongodb'

export type BriefScope = { teamId: string; userId: string }

export type BriefPreferencesDoc = BriefScope &
  Partial<BriefPreferences> & {
    _id?: ObjectId
    /** Daily summary cadence: last day shown, last day acted on, summaries ignored in a row. */
    digestState?: { lastShown?: string; lastActed?: string; ignored: number }
    /** Ids of summary and decision items the person set aside. */
    dismissedIds?: string[]
    /** What the person's answers taught: ids and answers only. */
    learning?: BriefLearning
    /**
     * Bumped each time a source is turned off. A signal keeps the revision it was written
     * under, so one written by an event in flight during the revocation never shows again.
     */
    consentRevision?: Partial<Record<BriefSource, number>>
    updatedAt: Date
  }

export type BriefSignalKind = 'meeting' | 'meeting_changed' | 'meeting_canceled' | 'mail' | 'git'

export type BriefSignal = BriefScope & {
  _id?: ObjectId
  /** One card per subject: `cal:<account>:<event>`, `mail:<trigger>` or `git:<resource key>`. */
  key: string
  source: BriefSource
  kind: BriefSignalKind
  /** The source's consent revision when written; any other revision is never shown. */
  consentRevision: number
  triggerId?: string
  connectedAccountId?: string
  /** The Personal Credential that authorized it: a reconnected account does not revive it. */
  credentialId?: string
  /** The Trigger's configRevision when written, and the category its query guaranteed then. */
  configRevision?: number
  category?: MailCategory
  /** A meeting's estimated start: arrival of the alert plus the Trigger's minutesBeforeStart. */
  startsAt?: Date
  /** The leads, in minutes, of the alerts that confirmed `startsAt`. */
  leads?: number[]
  /** Explicitly prepared private draft. It expires and is revoked with its occurrence. */
  agenda?: { version: string; revision: number; body: string }
  /** Last mail ids counted, so a redelivered or doubly-routed message counts once. */
  messageIds?: string[]
  count?: number
  sessionId?: string
  resourceKey?: string
  /** Whether a blocked state was seen, so its recovery is shown once. */
  blocked?: boolean
  /** Whether the latest event found it blocked; a block after a clear one starts a new round. */
  lastBlocked?: boolean
  round?: number
  /** Card variants the person set aside: a new phase or count shows again. */
  dismissedIds?: string[]
  /** The person's answer to one variant of this card. */
  answered?: { id: string; answer: BriefAnswer }
  receivedAt: Date
  updatedAt: Date
  /** Removed by Mongo once past. */
  expiresAt: Date
}

export const briefPreferences = () =>
  db().collection<BriefPreferencesDoc>('mexerica_berga_brief_preferences')

export const briefSignals = () => db().collection<BriefSignal>('mexerica_berga_brief_signals')

/** The announced start and its first receipt identify the agenda across reminder phases. */
export const meetingAgendaVersion = (signal: BriefSignal & { startsAt: Date }) =>
  `s.${String(signal._id)}.agenda.${String(signal.startsAt.getTime())}.${String(signal.receivedAt.getTime())}.${String(signal.consentRevision)}`

export async function hasBriefCredential(
  scope: BriefScope,
  accountId: string,
  credentialId: string,
): Promise<boolean> {
  return (
    ObjectId.isValid(credentialId) &&
    Boolean(
      await personalCredentials().findOne(
        { _id: new ObjectId(credentialId), ...scope, composioAccountId: accountId },
        { projection: { _id: 1 } },
      ),
    )
  )
}

let indexes: Promise<unknown> | undefined

/** Creates the brief's indexes once per process; the boot calls it, and so does every write. */
export function setupBriefIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    briefPreferences().createIndex(
      { teamId: 1, userId: 1 },
      { unique: true, name: 'mexerica_berga_brief_preferences_scope' },
    ),
    briefSignals().createIndex(
      { teamId: 1, userId: 1, key: 1 },
      { unique: true, name: 'mexerica_berga_brief_signal_key' },
    ),
    briefSignals().createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'mexerica_berga_brief_signal_expiry' },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export async function readPreferences(scope: BriefScope): Promise<{
  doc: BriefPreferencesDoc | null
  preferences: BriefPreferences
  saved: boolean
  revisions: Record<BriefSource, number>
}> {
  const doc = await briefPreferences().findOne({ teamId: scope.teamId, userId: scope.userId })
  const preferences = { ...DEFAULT_PREFERENCES }
  let saved = false

  if (doc) {
    for (const key of Object.keys(preferences) as (keyof BriefPreferences)[]) {
      if (doc[key] === undefined) continue
      Object.assign(preferences, { [key]: doc[key] })
      saved = true
    }
  }

  const revisions = {
    calendar: doc?.consentRevision?.calendar ?? 0,
    email: doc?.consentRevision?.email ?? 0,
    git: doc?.consentRevision?.git ?? 0,
  }

  return { doc, preferences, saved, revisions }
}

export const isDuplicateKey = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/**
 * Upsert of one card. A unique-key race means another write owns the card now: retried once
 * for a concurrent first insert, then given up, so a write whose filter excludes the current
 * card (a canceled meeting, a counted message) never overwrites it.
 */
export async function upsertSignal(
  scope: BriefScope,
  key: string,
  extra: Filter<BriefSignal>,
  update: UpdateFilter<BriefSignal>,
): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await briefSignals().updateOne({ ...scope, key, ...extra }, update, {
        upsert: true,
      })

      return Boolean(result.matchedCount || result.upsertedCount)
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
      if (attempt > 0) return false
    }
  }
}

export type Consent = { revision: number }

/**
 * The person's consent to the source, or null. Cards written under an earlier consent, and an
 * expired card of this subject the TTL monitor has not removed yet, are cleared first, so a
 * new event never adds to what a revocation or the expiry ended.
 */
export async function consent(
  scope: BriefScope,
  source: BriefSource,
  key: string,
  now: Date,
): Promise<Consent | null> {
  const { preferences, revisions } = await readPreferences(scope)

  if (!preferences[source]) return null
  const revision = revisions[source]

  await setupBriefIndexes()
  await briefSignals().deleteMany({
    ...scope,
    $or: [
      { source, consentRevision: { $ne: revision } },
      { key, expiresAt: { $lte: now } },
    ],
  })

  return { revision }
}
