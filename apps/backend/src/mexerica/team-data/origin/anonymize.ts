// Anonymizing a due account (MEP-1272): before every inherited collection has an eraser, the
// account row stops naming the person, and the copies of their name, address and photo kept on
// messages in teams that go on are replaced. Ids stay, so every reference still resolves.
import { randomBytes } from 'node:crypto'

import { db } from '@/lib/db'
import { normalizeInviteeEmail } from '@/lib/team-invitations'
import { teamInvitations } from '@/models'

import { ANONYMIZED_AT, REMOVED_PERSON_NAME } from '../../removed-person'
import { REWOUND_MESSAGES_COLLECTION } from '../../rewind/store'

import { deletionRequests } from './account-teams'
import { jobs, whileHeld } from './store'

import type { Job } from './store'
import type { Parent, Target } from './types'
import type { ClientSession, Document, Filter, UpdateFilter } from 'mongodb'

/** What the person is known by: the address, the name, the photo and every way to sign in. */
export const IDENTIFYING_FIELDS = [
  'passwordHash',
  'appleID',
  'googleID',
  'oidcID',
  'mfa',
  'mfaPending',
  'mfaFailures',
  'passkeyChallenge',
  'phone',
  'phoneNumber',
  'signupSource',
  'countryCode',
  'lastSignInCountry',
] as const

/** Runs a write in the job's transaction, under its lease and generation fence. */
type Destroying = (body: (session: ClientSession) => Promise<void>) => Promise<void>

const accounts = () => db().collection('users')
/** The messages of every conversation, and the ones a rewind set aside, which can return. */
const messages = () =>
  ['agent_messages', REWOUND_MESSAGES_COLLECTION].map((name) => db().collection(name))
const conversations = () => db().collection('agent_conversations')

/** Bumped when the scrub learns a new copy, so an account scrubbed before runs it again. */
export const COPIES_VERSION = 2

/** The same account id in any letter case; an ObjectId's hex has nothing a pattern reads. */
const sameId = (id: string) => ({ $regex: `^${id.toLowerCase()}$`, $options: 'i' })

/**
 * Makes the deleted account unidentifiable, in the job's transaction. The address and the
 * username stay unique, as their indexes ask, but are random: nothing recovers the old ones.
 * Only a row already disabled by the deletion is touched.
 */
export async function anonymizeAccount(target: Target, generation: Date, session: ClientSession) {
  const random = randomBytes(12).toString('hex')
  const row = await accounts().findOne(
    { _id: target.oid, deletedAt: { $exists: true }, [ANONYMIZED_AT]: { $exists: false } },
    { projection: { email: 1 }, session },
  )

  // The invitations to the address go before it does: nothing could find them afterwards.
  if (typeof row?.email === 'string')
    await teamInvitations().deleteMany(
      { inviteeEmail: normalizeInviteeEmail(row.email) },
      { session },
    )
  const { modifiedCount } = await accounts().updateOne(
    { _id: target.oid, deletedAt: { $exists: true }, [ANONYMIZED_AT]: { $exists: false } },
    {
      $set: {
        email: `removed-${random}@removed.invalid`,
        username: `removed-${random}`,
        name: REMOVED_PERSON_NAME,
        avatarURL: '',
        [ANONYMIZED_AT]: target.now,
        updatedAt: target.now,
      },
      $unset: Object.fromEntries(IDENTIFYING_FIELDS.map((field) => [field, ''])),
    },
    { session },
  )

  await deletionRequests().updateOne(
    { _id: target.id, requestedAt: generation },
    { $set: { email: '', anonymizedAt: target.now, updatedAt: target.now } },
    { session },
  )

  return modifiedCount ? ['email', 'name', 'username', 'avatarURL', ...IDENTIFYING_FIELDS] : []
}

const REPLY_BATCH = 500

async function update(
  filter: Filter<Document>,
  change: UpdateFilter<Document>,
  arrayFilters?: Document[],
  collections = messages(),
) {
  let count = 0

  for (const collection of collections)
    count += (await collection.updateMany(filter, change, arrayFilters ? { arrayFilters } : {}))
      .modifiedCount

  return count
}

/** The replies that quote one of the person's messages, in the same chat. */
async function replies(id: ReturnType<typeof sameId>) {
  const sent = messages().map((collection) =>
    collection.find(
      { 'metadata.sender.type': 'user', 'metadata.sender.id': id },
      { projection: { sessionId: 1, messageId: 1 } },
    ),
  )
  let count = 0
  let batch: { sessionId: unknown; messageId: unknown }[] = []
  const flush = async () => {
    if (!batch.length) return
    count += await update(
      {
        $or: batch.map((row) => ({
          sessionId: row.sessionId,
          'metadata.replyTo.id': row.messageId,
        })),
      },
      {
        $set: {
          'metadata.replyTo.authorName': REMOVED_PERSON_NAME,
          'metadata.replyTo.removed': true,
        },
      },
    )
    batch = []
  }

  for (const rows of sent)
    for await (const row of rows) {
      batch.push({ sessionId: row.sessionId, messageId: row.messageId })
      if (batch.length >= REPLY_BATCH) await flush()
    }
  await flush()

  return count
}

/**
 * Replaces the copies of the person's name, address and photo that messages and the Inbox's
 * sign-in asks keep, outside the transaction (a team's history can be large). Running it again
 * changes nothing more.
 */
export async function scrubNameCopies(target: Target) {
  const id = sameId(target.id)
  const removed = { displayName: REMOVED_PERSON_NAME, removed: true }
  const set = (path: string) =>
    Object.fromEntries(Object.entries(removed).map(([key, value]) => [`${path}.${key}`, value]))

  return {
    senders: await update(
      { 'metadata.sender.type': 'user', 'metadata.sender.id': id },
      {
        $set: set('metadata.sender'),
        $unset: { 'metadata.sender.email': '', 'metadata.sender.avatarURL': '' },
      },
    ),
    onBehalfOf: await update(
      { 'metadata.sender.onBehalfOf.id': id },
      { $set: set('metadata.sender.onBehalfOf') },
    ),
    channelPosts: await update(
      { 'metadata.channelPost.sender.type': 'user', 'metadata.channelPost.sender.id': id },
      {
        $set: set('metadata.channelPost.sender'),
        $unset: {
          'metadata.channelPost.sender.email': '',
          'metadata.channelPost.sender.avatarURL': '',
        },
      },
    ),
    mentions: await update(
      { 'metadata.mentions.id': id },
      { $set: { 'metadata.mentions.$[person].displayName': REMOVED_PERSON_NAME } },
      [{ 'person.id': id }],
    ),
    reactions: await update(
      { reactions: { $elemMatch: { 'by.type': 'user', 'by.id': id } } },
      { $set: { 'reactions.$[person].by.name': REMOVED_PERSON_NAME } },
      [{ 'person.by.type': 'user', 'person.by.id': id }],
    ),
    replies: await replies(id),
    // The Inbox's "{name} is waiting for a sign-in" and its push name who asked and who was asked.
    signInRequesters: await update(
      { 'signInRequest.requesterId': id },
      { $set: { 'signInRequest.requesterName': REMOVED_PERSON_NAME } },
      undefined,
      [conversations()],
    ),
    signInAsked: await update(
      { 'signInRequest.askedUserIds.0': id },
      { $set: { 'signInRequest.askedName': REMOVED_PERSON_NAME } },
      undefined,
      [conversations()],
    ),
  }
}

/**
 * The person stops being identifiable at the due date even while other collections still wait
 * for their erasers (MEP-1272): the row first, with its part of the receipt, then the copies.
 */
export async function anonymize(
  job: Job,
  token: string,
  parent: Parent,
  target: Target,
  destroying: Destroying,
) {
  const { anonymize: row, scrub } = parent

  if (!row || job.anonymized?.copiesVersion === COPIES_VERSION) return
  if (!job.anonymized)
    await destroying(async (session) => {
      const fields = await row(target, job.generation, session)

      await jobs().updateOne(
        { _id: job._id },
        { $set: { anonymized: { at: target.now, fields } } },
        { session },
      )
    })
  const copies = (await scrub?.(target)) ?? {}

  await whileHeld(job._id, token, async (session) => {
    await jobs().updateOne(
      { _id: job._id },
      {
        $set: {
          'anonymized.copies': copies,
          'anonymized.copiesAt': target.now,
          'anonymized.copiesVersion': COPIES_VERSION,
        },
      },
      { session },
    )
  })
}
