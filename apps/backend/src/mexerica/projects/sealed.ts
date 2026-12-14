// "Só eu" project notes (MEP-501): sealed on the author's own devices with a key from their
// Vault, so the server keeps only ciphertext. It never sees, searches or sends their text; only
// the author, signed in as a person, reads their own. The key epoch per person and team stops a
// write sealed with a key that a rotation already replaced (409), and the count of entries per
// key tells the app when an old key may leave the keyring.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { entries, indexes } from '@/mexerica/notebooks/store'

import { canSeeProject } from './access'
import { NOTE_LIMITS, noteTarget } from './notes'
import { epochId, keyEpochs } from './sealed-departure'

import type { ProjectActor } from './service'
import type { ProjectStore } from './store'
import type { NotebookEntry } from '@/mexerica/notebooks/store'

export const SEALED_ALG = 'A256GCM'
const KEY_ID = /^[A-Za-z0-9_-]{8,64}$/u
const B64 = /^[A-Za-z0-9+/]+={0,2}$/u
/** AES-GCM adds 16 bytes; a 4-byte-per-character note fits. Base64 grows by a third. */
const MAX_CIPHERTEXT = Math.ceil(((NOTE_LIMITS.note * 4 + 16) * 4) / 3) + 4

const keyId = z.string().regex(KEY_ID)

export const sealedSchema = z
  .object({
    kind: z.enum(['note', 'decision']),
    ciphertext: z.string().min(24).max(MAX_CIPHERTEXT).regex(B64),
    nonce: z.string().length(16).regex(B64),
    keyId,
    alg: z.literal(SEALED_ALG),
  })
  .strict()
export type SealedInput = z.infer<typeof sealedSchema>
/** The app names a new entry itself, because the entry id is bound into the sealed bytes. */
export const sealedCreateSchema = sealedSchema.extend({
  id: z
    .string()
    .regex(/^[a-f0-9-]{36}$/u)
    .optional(),
})
export const epochSchema = z.object({ from: keyId.nullable(), to: keyId }).strict()

const conflict = (
  code = 'conflict',
  message = 'Changed elsewhere; read again and retry',
): never => {
  throw new AppError(409, code, message)
}
const notFound = (): never => {
  throw new AppError(404, 'project_not_found', 'Project not found')
}

/** Only the author's own sealed entries, in this team; never by project visibility alone. */
const mine = (actor: ProjectActor) => ({
  teamId: actor.teamId,
  authorId: actor.userId,
  audience: 'me' as const,
  sealed: true as const,
})

function view(row: NotebookEntry) {
  return {
    id: row._id,
    projectId: row.projectId,
    kind: row.kind,
    ciphertext: row.ciphertext,
    nonce: row.nonce,
    keyId: row.keyId,
    alg: row.alg,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function currentEpoch(actor: ProjectActor): Promise<string | null> {
  return (await keyEpochs().findOne({ _id: epochId(actor.teamId, actor.userId) }))?.keyId ?? null
}

/** The current key and how many sealed entries each key still opens, for rotation and cleanup. */
export async function keyState(actor: ProjectActor) {
  const counts = await entries()
    .aggregate<{ _id: string; n: number }>([
      { $match: mine(actor) },
      { $group: { _id: '$keyId', n: { $sum: 1 } } },
    ])
    .toArray()

  return {
    keyId: await currentEpoch(actor),
    entries: Object.fromEntries(counts.map((row) => [row._id, row.n])),
  }
}

/** Moves the epoch from `from` to `to`, only when `from` is still current (compare and swap). */
export async function moveEpoch(actor: ProjectActor, from: string | null, to: string) {
  const _id = epochId(actor.teamId, actor.userId)
  const at = new Date()

  try {
    const moved =
      from === null
        ? await keyEpochs().insertOne({
            _id,
            teamId: actor.teamId,
            userId: actor.userId,
            keyId: to,
            updatedAt: at,
          })
        : await keyEpochs().updateOne({ _id, keyId: from }, { $set: { keyId: to, updatedAt: at } })

    if ('matchedCount' in moved && !moved.matchedCount) conflict('note_key_changed')
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) conflict('note_key_changed')
    throw error
  }

  return keyState(actor)
}

async function current(actor: ProjectActor, input: SealedInput) {
  if ((await currentEpoch(actor)) !== input.keyId)
    conflict('note_key_changed', 'Your notes key changed; read the keyring again')
}

export async function listSealed(actor: ProjectActor, projectId?: string) {
  const rows = await entries()
    .find({ ...mine(actor), ...(projectId ? { projectId } : {}), purged: { $ne: true } })
    .sort({ updatedAt: -1 })
    .limit(1_000)
    .toArray()

  return rows.map(view)
}

export async function createSealed(
  store: ProjectStore,
  actor: ProjectActor,
  projectId: string,
  { id: wanted, ...input }: z.infer<typeof sealedCreateSchema>,
) {
  const project = await store.get(actor.teamId, projectId)

  if (!project || !canSeeProject(project, actor.userId)) return notFound()
  await indexes()
  await current(actor, input)
  const count = await entries().countDocuments({ ...mine(actor), projectId, kind: input.kind })

  if (count >= NOTE_LIMITS.perKind)
    throw new AppError(
      409,
      'project_notes_full',
      `A project keeps up to ${String(NOTE_LIMITS.perKind)} of each`,
    )
  const id = wanted ?? randomUUID()
  const now = new Date()
  const row: NotebookEntry = {
    _id: id,
    teamId: actor.teamId,
    target: noteTarget(projectId),
    projectId,
    audience: 'me',
    sealed: true,
    authorId: actor.userId,
    origin: 'human',
    readers: [],
    invited: [],
    publicEpoch: 0,
    // A random value per entry: the unique index allows one empty array only (C3).
    hashes: [`sealed:${id}`],
    words: [],
    text: '',
    version: 1,
    createdAt: now,
    updatedAt: now,
    expiresAt: null,
    forgottenAt: null,
    ...input,
  }

  try {
    await entries().insertOne(row)
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) conflict()
    throw error
  }

  return view(row)
}

export async function updateSealed(
  actor: ProjectActor,
  id: string,
  version: number,
  input: SealedInput,
) {
  await current(actor, input)
  const row = await entries().findOneAndUpdate(
    { ...mine(actor), _id: id, version },
    { $set: { ...input, updatedAt: new Date() }, $inc: { version: 1 } },
    { returnDocument: 'after' },
  )

  if (!row) return conflict()

  return view(row)
}

/** Forgetting a sealed note deletes it: there is no hash to keep and no text to purge. */
export async function deleteSealed(actor: ProjectActor, id: string) {
  const gone = await entries().deleteOne({ ...mine(actor), _id: id })

  if (!gone.deletedCount) notFound()
}

/** "Delete unreadable notes": the author's own entries sealed with a key none of their devices opens. */
export async function deleteSealedByKey(actor: ProjectActor, keyIdToDrop: string) {
  if ((await currentEpoch(actor)) === keyIdToDrop)
    throw new AppError(409, 'note_key_current', 'The current key still opens its notes')
  let deleted = 0

  // The deletion and its trace land together. The trace is for support and proof of a start
  // over: when, which key and how many, never what the notes said; nothing deleted, no trace.
  await withTransaction(async (session) => {
    deleted = (await entries().deleteMany({ ...mine(actor), keyId: keyIdToDrop }, { session }))
      .deletedCount
    if (!deleted) return
    await keyEpochs().updateOne(
      { _id: epochId(actor.teamId, actor.userId) },
      {
        $push: {
          deletions: {
            $each: [{ at: new Date(), keyId: keyIdToDrop, count: deleted }],
            $slice: -20,
          },
        },
      },
      { session },
    )
  })

  return { deleted }
}
