// The saved versions of a Bot's standing instructions (MEP-1792), as deliverables keep theirs:
// written in the same transaction as the instructions, so neither exists without the other.
import { randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { findSecrets } from '@/lib/secrets/scan'
import { forgetProposedInstructions } from '@/mexerica/chat-settings/forget'
import { forgetComparisonsOfVersion } from '@/mexerica/instruction-compare/store'

import { forgetImportedInstructions } from './imported'

import type { ClientSession } from 'mongodb'

export const MAX_INSTRUCTION_VERSIONS = 50

/**
 * How a text came to be: the owner wrote it, approved it on a card or restored it, the Bot wrote
 * it, or it was imported. `earlier` is the text a Bot already had when its history began.
 */
export type InstructionSource = 'person' | 'card' | 'bot' | 'import' | 'restore' | 'earlier'

export type InstructionChange = {
  source: InstructionSource
  /** The newest version the person was looking at; the change is refused once another is newer. */
  expectedRevision?: number
}

export type InstructionVersionDoc = {
  _id: string
  sessionId: string
  /** The Bot's owner: the only person who reads or restores a version. */
  userId: string
  teamId?: string
  revision: number
  instructions: string
  source: InstructionSource
  /** Unknown for `earlier`: nothing recorded when that text was written. */
  createdAt?: Date
}

/** Keys, and a password written in words; a long random part alone may be a link to a document. */
const holdsSecret = async (text: string) =>
  (await findSecrets(text)).some(({ kind }) => kind !== 'high-entropy')

type BotBefore = { userId: string; teamId?: string; instructions?: string }

export const instructionVersions = () =>
  db().collection<InstructionVersionDoc>('mexerica_bot_instruction_versions')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    instructionVersions().createIndex(
      { sessionId: 1, revision: -1 },
      { name: 'mexerica_bot_instruction_versions_bot', unique: true },
    ),
    instructionVersions().createIndex(
      { userId: 1 },
      { name: 'mexerica_bot_instruction_versions_owner' },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

async function record(
  bot: BotBefore & { sessionId: string },
  text: string,
  { source, expectedRevision }: InstructionChange,
  session: ClientSession,
) {
  const { sessionId, userId, teamId } = bot
  const before = bot.instructions ?? ''
  const newest = await latestInstructionVersion(sessionId, session)

  if (expectedRevision !== undefined && newest?.revision !== expectedRevision)
    throw new AppError(409, 'conflict', 'The instructions changed. Open the versions again.')
  if (before === text) return
  const version = (
    revision: number,
    row: Pick<InstructionVersionDoc, 'instructions' | 'source' | 'createdAt'>,
  ): InstructionVersionDoc => ({
    _id: randomUUID(),
    sessionId,
    userId,
    ...(teamId ? { teamId } : {}),
    revision,
    ...row,
  })
  let next = (newest?.revision ?? 0) + 1

  // Written before the history began, or by a server that keeps none. One with a key or a password
  // is not copied: a person who takes it out of the instructions must not find it here.
  if (before && newest?.instructions !== before && !(await holdsSecret(before)))
    await instructionVersions().insertOne(
      version(next++, { instructions: before, source: 'earlier' }),
      { session },
    )
  await instructionVersions().insertOne(
    version(next, { instructions: text, source, createdAt: new Date() }),
    { session },
  )
  await instructionVersions().deleteMany(
    { sessionId, revision: { $lte: next - MAX_INSTRUCTION_VERSIONS } },
    { session },
  )
}

/**
 * Runs `write`, which sets the Bot's instructions to `text` and returns the Bot as it was, and
 * keeps the text as a version. Two writes at once meet on the Bot itself, so both are kept.
 * An update that leaves the instructions alone (`text` undefined) only writes.
 */
export async function keepingInstructionVersion<T extends BotBefore>(
  sessionId: string,
  text: string | undefined,
  change: InstructionChange,
  write: (session?: ClientSession) => Promise<T | null>,
): Promise<T | null> {
  if (text === undefined) return write()
  let bot: T | null = null

  await ready()
  await withTransaction(async (session) => {
    bot = await write(session)
    if (bot) await record({ ...bot, sessionId }, text, change, session)
  })

  return bot
}

export const latestInstructionVersion = (sessionId: string, session?: ClientSession) =>
  instructionVersions().findOne({ sessionId }, { sort: { revision: -1 }, session })

export const listInstructionVersions = (sessionId: string, userId: string) =>
  instructionVersions()
    .find({ sessionId, userId }, { projection: { instructions: 0 } })
    .sort({ revision: -1 })
    .toArray() as Promise<Omit<InstructionVersionDoc, 'instructions'>[]>

/** The newest version before `revision` whose text is not `text`. */
export const previousInstructionVersion = (
  sessionId: string,
  userId: string,
  { revision, instructions }: Pick<InstructionVersionDoc, 'revision' | 'instructions'>,
) =>
  instructionVersions().findOne(
    { sessionId, userId, revision: { $lt: revision }, instructions: { $ne: instructions } },
    { sort: { revision: -1 } },
  )

export const getInstructionVersion = (sessionId: string, userId: string, revision: number) =>
  instructionVersions().findOne({ sessionId, userId, revision })

/**
 * Erases one version's text for good, also from the cards that showed it, the record of the
 * import that brought it and the comparisons answered with it. Asked twice, the second finds nothing left to do. The newest one is the
 * text in use, so it is never erased.
 */
export async function deleteInstructionVersion(
  sessionId: string,
  userId: string,
  revision: number,
): Promise<'deleted' | 'in_use' | 'not_found'> {
  const newest = await latestInstructionVersion(sessionId)

  if (newest?.userId !== userId) return 'not_found'
  // Revisions only grow: one that is not the newest now never becomes it.
  if (revision >= newest.revision) return 'in_use'
  const row = await getInstructionVersion(sessionId, userId, revision)

  if (!row) return 'deleted'
  // The copies first: once the version is gone, nothing knows which text to look for.
  await forgetProposedInstructions(sessionId, row.instructions)
  await forgetImportedInstructions(sessionId, userId, row.instructions)
  await forgetComparisonsOfVersion({ sessionId, userId }, revision)
  await instructionVersions().deleteOne({ _id: row._id })

  return 'deleted'
}
