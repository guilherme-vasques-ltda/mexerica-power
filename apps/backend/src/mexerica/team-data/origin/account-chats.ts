// The conversations of a deleted account. The ones only the person could open go whole, with what
// hangs from them. Where other people go on, what the person wrote there loses its text and the
// message stays in its place. Off by default: see config/mexerica-account-erasure.ts.
import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { withTranscriptWriteLock } from '@/lib/agent/db/transcript-write-lock'
import { purgeConversationAttribution } from '@/lib/agent/memory-slots/attribution-db'
import { fallbackTitle } from '@/lib/agent/title-fallback'
import { revokeSessionTokens } from '@/lib/internal-token/revocation'

import { BY_SESSION, eraseTriggers } from '../../bot-deletion/rows'
import { UNSET_OUTSIDE_SPANS } from '../../outside-content'
import { REWOUND_MESSAGES_COLLECTION } from '../../rewind/store'
import { deleteIndexedMessages } from '../../search/forget-texts'

import { collection, countSteps, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Manifest, Target } from './types'
import type { Document } from 'mongodb'

export const REMOVED_MESSAGE_TEXT = 'Message removed'

const name = 'account-chats'
const chats = 'agent_conversations'
const MESSAGES = ['agent_messages', REWOUND_MESSAGES_COLLECTION]
const SEAL = 'agent_journal_seal'
const REWINDS = 'mexerica_conversation_rewinds'
const SET_ASIDE = ['aside', 'bot.aside'].flatMap((aside) => [
  `${aside}.compactionSummary`,
  `${aside}.compactionMessageCount`,
])
const BATCH = 500
/** A report about the person waits for its own decision and its own deadline. */
const CHILDREN = Object.entries(BY_SESSION).filter(([row]) => row !== 'mexerica_moderation_reports')
const removedParts = [{ type: 'text', text: REMOVED_MESSAGE_TEXT }]

/** Conversations nobody else reads (lib/agent/db/access.ts); in doubt, one counts as shared. */
const onlyTheirs = ({ id }: Target): Document => ({
  userId: sameId(id),
  external: { $exists: false },
  $or: [
    { teamId: null },
    { botTopicOf: { $exists: true } },
    { kind: { $ne: 'channel' }, avatar: { $exists: true } },
    {
      generalAccess: 'none',
      participantIds: { $not: { $elemMatch: { $not: sameId(id) } } },
      'guestAgentIds.0': { $exists: false },
      'guestSpans.0': { $exists: false },
    },
  ],
})

const saved = (manifest?: Manifest) => (manifest?.refs?.sessions ?? []).map((ref) => ref.id!)

async function privateSessions(target: Target, known: string[] = []) {
  const found = await collection(chats).distinct('sessionId', onlyTheirs(target))
  const ids = new Set<string>([...known, ...found.filter((id) => typeof id === 'string' && id)])

  if (!ids.size) return []
  // A row of someone else's under the same id keeps everything that hangs from that id.
  const taken = await collection(chats).distinct('sessionId', {
    sessionId: { $in: [...ids] },
    $nor: [onlyTheirs(target)],
  })

  return [...ids].filter((id) => !taken.includes(id))
}

const privateSteps = (target: Target, ids: string[]): Step[] => [
  ...CHILDREN.map(([row, field]) => ({
    collection: row,
    filter: { [field]: { $in: ids } },
  })),
  // A server that seals the audit journal keeps its place: the sealed copies have their own term.
  ...(config.journal.s3Bucket
    ? []
    : [{ collection: SEAL, filter: { _id: { $in: ids.map((id) => `s:${id}`) } } }]),
  {
    collection: chats,
    filter: { sessionId: { $in: ids }, userId: sameId(target.id) },
  },
]

/** What the person wrote and still has its text. A message with no sender is its owner's. */
const written = ({ id }: Target, except: string[]): Document => ({
  sessionId: { $nin: except },
  textRemovedAt: { $exists: false },
  $or: [
    { 'metadata.sender.type': 'user', 'metadata.sender.id': sameId(id) },
    { role: 'user', 'metadata.sender': { $exists: false }, userId: sameId(id) },
  ],
})

/** A notice that carries one post of theirs and nobody else's. */
const notices = ({ id }: Target, except: string[]): Document => ({
  sessionId: { $nin: except },
  textRemovedAt: { $exists: false },
  'metadata.channelPost.sender.type': 'user',
  'metadata.channelPost.sender.id': sameId(id),
  'metadata.channelPost.more': 0,
})

const countIn = async (filter: Document) => {
  let count = 0

  for (const each of MESSAGES) count += await collection(each).countDocuments(filter)

  return count
}

/** The first line and the title a shared conversation took from a message that lost its text. */
async function forgetOpening(sessionId: string, messageIds: string[]) {
  const first = await collection('agent_messages').findOne(
    { sessionId },
    { sort: { index: 1 }, projection: { messageId: 1 } },
  )

  if (!first || !messageIds.includes(String(first.messageId))) return
  const row = await collection(chats).findOne(
    { sessionId },
    { projection: { firstMessage: 1, title: 1, titleManuallySet: 1 } },
  )
  const taken =
    typeof row?.firstMessage === 'string' &&
    row.firstMessage &&
    !row.titleManuallySet &&
    row.title === fallbackTitle(row.firstMessage)

  await collection(chats).updateOne(
    { sessionId },
    {
      $set: {
        firstMessage: '',
        ...(taken ? { title: REMOVED_MESSAGE_TEXT } : {}),
      },
    },
  )
}

/**
 * Takes the text out of these messages of one conversation. The copies go first and the messages
 * last, so a stop halfway leaves the messages to be found again.
 */
async function removeTexts(sessionId: string, ownerId: string, messageIds: string[], at: Date) {
  const theirs = { sessionId, messageId: { $in: messageIds } }

  await withTranscriptWriteLock(sessionId, ownerId, async () => {
    // An app that still holds the old transcript cannot write the text back.
    await agentConversations().updateOne(
      { sessionId },
      { $addToSet: { moderatedMessageIds: { $each: messageIds } } },
    )
    await forgetOpening(sessionId, messageIds)
    await deleteIndexedMessages({ sessionId, messageIds, keptGroupIds: [] })
    for (const each of MESSAGES)
      await collection(each).updateMany(
        { sessionId, 'metadata.replyTo.id': { $in: messageIds } },
        {
          $set: {
            'metadata.replyTo.text': REMOVED_MESSAGE_TEXT,
            updatedAt: at,
          },
        },
      )
    for (const each of MESSAGES)
      await collection(each).updateMany(theirs, {
        $set: { parts: removedParts, textRemovedAt: at, updatedAt: at },
        $unset: {
          'metadata.device': '',
          'metadata.answeredCard': '',
          'metadata.resourceUrl': '',
          ...UNSET_OUTSIDE_SPANS,
          feedback: '',
        },
      })
    // The summary the AI goes on from may quote them: it is made again from what is left. The one
    // a rewind set aside would come back with it.
    await collection(REWINDS).updateMany(
      { $or: [{ sessionId }, { 'bot.sessionId': sessionId }] },
      { $unset: Object.fromEntries(SET_ASIDE.map((field) => [field, ''])) },
    )
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: { transcriptUpdatedAt: at },
        $unset: { compactionSummary: '', compactionMessageCount: '' },
      },
    )
  })
}

async function removeSharedTexts(target: Target, except: string[]) {
  for (const each of MESSAGES)
    for (;;) {
      const rows = await collection(each)
        .find(written(target, except), {
          projection: { sessionId: 1, userId: 1, messageId: 1 },
        })
        .limit(BATCH)
        .toArray()

      if (!rows.length) break
      for (const [sessionId, group] of Map.groupBy(rows, (row) => String(row.sessionId)))
        await removeTexts(
          sessionId,
          String(group[0]!.userId),
          group.map((row) => String(row.messageId)),
          target.now,
        )
    }
  for (const each of MESSAGES)
    await collection(each).updateMany(notices(target, except), {
      $set: {
        parts: removedParts,
        'metadata.channelPost.text': REMOVED_MESSAGE_TEXT,
        textRemovedAt: target.now,
        updatedAt: target.now,
      },
    })
}

const left = async (target: Target, ids: string[]) => ({
  ...(await countSteps(privateSteps(target, ids))),
  shared_texts: await countIn(written(target, ids)),
  shared_notices: await countIn(notices(target, ids)),
})

export const accountChats: Domain = {
  name,
  kind: 'account',
  collections: [chats, ...MESSAGES, SEAL, ...CHILDREN.map(([row]) => row)],
  async discover(target) {
    const ids = await privateSessions(target)

    return {
      counts: await left(target, ids),
      refs: { sessions: ids.map((id) => ({ id })) },
    }
  },
  effects: (target, manifest) => [
    {
      key: `chats:${target.id}`,
      run: async () => {
        const ids = await privateSessions(target, saved(manifest))

        await revokeSessionTokens(ids, 'deleted')
        await eraseTriggers({
          _id: '',
          teamId: '',
          userId: target.id,
          sessionIds: ids,
        })
        for (const id of ids) await purgeConversationAttribution(id)
        await removeSharedTexts(target, ids)

        return true
      },
    },
  ],
  async erase(target, manifest, session) {
    const ids = await privateSessions(target, saved(manifest))

    await runSteps(privateSteps(target, ids), session)
    await collection(chats).updateMany(
      { leadAgentSessionId: { $in: ids } },
      { $unset: { leadAgentSessionId: '' } },
      { session },
    )
    // A chat of the team's forgets the Bots that went.
    for (const field of ['agentSessionIds', 'guestAgentIds'])
      await collection(chats).updateMany(
        { [field]: { $in: ids } },
        { $pull: { [field]: { $in: ids } } as never },
        { session },
      )
  },
  residue: async (target, manifest) => left(target, await privateSessions(target, saved(manifest))),
  stale: async (target, manifest) => {
    const known = new Set(saved(manifest))

    return (await privateSessions(target)).some((id) => !known.has(id))
  },
}
