// What the server remembers to keep a Task's Linear issue up to date: who agreed, and for each Task
// the issue it follows and the facts already sent. Ids only, never issue content.
import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { currentEntry, notMember, stillMember } from '../official-mcp/membership'

export type IssueConsent = {
  teamId: string
  projectId: string
  userId: string
  /** The link generation this answer is about. */
  generation: string
  /** The person's entry in the team; leaving ends the answer. */
  membership: number
  allowed: boolean
  at: Date
  /** The answer about creating issues; absent while never asked. */
  create?: { allowed: boolean; at: Date }
}

export type SentFact = {
  key: string
  issueId: string
  generation: string
  /** `closed` is never tried again, and nothing was written. */
  status: 'sent' | 'closed'
  at: Date
}

export type StateSeen = { issueId: string; type: string; position: number }

export type TaskLink = {
  teamId: string
  projectId: string
  sessionId: string
  ownerUserId: string
  /** The internal Linear id; null while there is none. */
  issueId: string | null
  /** The owner took the issue off: none is created or adopted again. */
  unlinked?: boolean
  generation: string
  origin: 'created' | 'chosen' | 'issue'
  facts: SentFact[]
  /** The workflow state last seen, so a move made by hand is not undone. */
  seen?: StateSeen | null
  lease?: { holder: string; until: Date } | null
  nextAttemptAt: Date
  /** When an event last asked for this one. */
  wokenAt?: Date
  /** Since when it is waiting for work to land, to look less and less often. */
  waitingSince?: Date | null
  attempts: number
  failingSince?: Date | null
  gaveUp?: boolean
  lastError?: string | null
  /** No single team to create the issue in. */
  choose?: boolean
  createdAt: Date
  updatedAt: Date
}

export const issueConsents = () => db().collection<IssueConsent>('mexerica_project_issue_consents')
export const taskLinks = () => db().collection<TaskLink>('mexerica_project_issue_tasks')

let indexes: Promise<unknown> | undefined

export function prepareSyncIndexes() {
  indexes ??= Promise.all([
    issueConsents().createIndex({ teamId: 1, projectId: 1, userId: 1 }, { unique: true }),
    taskLinks().createIndex({ teamId: 1, projectId: 1, sessionId: 1 }, { unique: true }),
    taskLinks().createIndex({ teamId: 1, issueId: 1 }),
    taskLinks().createIndex({ nextAttemptAt: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export type Person = { teamId: string; projectId: string; userId: string }

export const findConsent = ({ teamId, projectId, userId }: Person) =>
  issueConsents().findOne({ teamId, projectId, userId })

/** The answer that counts: given for the link as it is now, in the person's current stay in the team. */
export async function consentFor(person: Person, generation: string) {
  const found = await findConsent(person)

  return found?.generation === generation && (await stillMember(found)) ? found : null
}

/**
 * Saying the same thing again keeps when it was first said. A yes answers about creating issues too
 * only when the person was told so, and never over a no they gave to that before.
 */
export async function saveConsent(
  person: Person,
  generation: string,
  allowed: boolean,
  toldOfCreating: boolean,
) {
  await prepareSyncIndexes()
  const current = await consentFor(person, generation)

  if (current?.allowed === allowed) return
  const { teamId, projectId, userId } = person
  const membership = await currentEntry(teamId, userId)

  if (membership === null) throw notMember()
  const at = new Date()
  const answer = { generation, membership, allowed, at }

  const refused = current?.create?.allowed === false

  await issueConsents().updateOne(
    { teamId, projectId, userId },
    refused
      ? { $set: answer }
      : allowed && toldOfCreating
        ? { $set: { ...answer, create: { allowed, at } } }
        : { $set: answer, $unset: { create: '' } },
    { upsert: true },
  )
}

/** A yes to creating issues for somebody whose own yes counts and who never answered about it. */
export async function fillCreateConsent(person: Person, generation: string) {
  if (!(await consentFor(person, generation))?.allowed) return
  const { teamId, projectId, userId } = person

  await issueConsents().updateOne(
    { teamId, projectId, userId, generation, allowed: true, create: { $exists: false } },
    { $set: { create: { allowed: true, at: new Date() } } },
  )
}

/** Answers only about creating issues; false when the person's yes does not count. */
export async function saveCreateConsent(person: Person, generation: string, allowed: boolean) {
  const current = await consentFor(person, generation)

  if (!current?.allowed) return false
  if (current.create?.allowed === allowed) return true
  const { teamId, projectId, userId } = person
  const saved = await issueConsents().updateOne(
    { teamId, projectId, userId, generation, allowed: true },
    { $set: { create: { allowed, at: new Date() } } },
  )

  return saved.matchedCount > 0
}

type NewLink = Pick<
  TaskLink,
  'teamId' | 'projectId' | 'sessionId' | 'ownerUserId' | 'generation' | 'origin' | 'issueId'
>

/** The Task's ledger, made once; an existing one is returned as it is. */
export async function ensureTaskLink(link: NewLink) {
  await prepareSyncIndexes()
  const { teamId, projectId, sessionId, ...rest } = link
  const at = { teamId, projectId, sessionId }
  const now = new Date()

  try {
    await taskLinks().updateOne(
      at,
      {
        $setOnInsert: {
          ...rest,
          facts: [],
          attempts: 0,
          nextAttemptAt: new Date(0),
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    )
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
  }

  return (await taskLinks().findOne(at))!
}

export async function removeProjectSync(teamId: string, projectId: string) {
  await Promise.all([
    issueConsents().deleteMany({ teamId, projectId }),
    taskLinks().deleteMany({ teamId, projectId }),
  ])
}
