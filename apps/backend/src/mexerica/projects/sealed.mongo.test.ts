import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { entries } from '@/mexerica/notebooks/store'

import { createNote, listNotes } from './notes'
import { projectBlock } from './prompt'
import {
  createSealed,
  deleteSealed,
  deleteSealedByKey,
  keyState,
  listSealed,
  moveEpoch,
  updateSealed,
} from './sealed'
import { dropSealedOnDeparture, keyEpochs } from './sealed-departure'
import { mongoProjectStore as store, projects } from './store'

import type { SealedInput } from './sealed'
import type { ProjectActor } from './service'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const at = new Date('2026-12-13T03:00:00Z')
const as = (userId: string): ProjectActor => ({ teamId: team, userId, role: 'EDITOR' })
const K1 = 'key-one-0001'
const K2 = 'key-two-0002'
const sealed = (keyId = K1, kind: SealedInput['kind'] = 'note'): SealedInput => ({
  kind,
  ciphertext: Buffer.from(randomUUID()).toString('base64'),
  nonce: Buffer.from('twelve bytes').toString('base64'),
  keyId,
  alg: 'A256GCM',
})
const status = async (work: Promise<unknown>) =>
  work.then(
    () => 200,
    (error: { status?: number }) => error.status ?? 500,
  )

async function project(visibility: 'team' | 'private' = 'team') {
  const doc = {
    _id: randomUUID(),
    teamId: team,
    name: 'Loja',
    folder: `loja-${randomUUID().slice(0, 8)}`,
    repos: [],
    instructions: '',
    visibility,
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: at,
    updatedAt: at,
  }

  await store.insert(doc)

  return doc
}

describe.skipIf(!mongoEnabled)('sealed "só eu" notes in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Loja',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      members: [
        { userId: new ObjectId(ana), role: 'ADMINISTRATOR', joinedAt: at },
        { userId: new ObjectId(bia), role: 'EDITOR', joinedAt: at },
      ],
      createdAt: at,
      updatedAt: at,
    })
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await entries().deleteMany({ teamId: team })
    await keyEpochs().deleteMany({ teamId: team })
    await teams().deleteOne({ _id: new ObjectId(team) })
    await closeDb()
  })

  test('the server keeps ciphertext only, and only its author reads it', async () => {
    const loja = await project()

    expect(await status(createSealed(store, as(ana), loja._id, sealed()))).toBe(409)
    await moveEpoch(as(ana), null, K1)
    const a = await createSealed(store, as(ana), loja._id, sealed())
    const b = await createSealed(store, as(ana), loja._id, sealed(K1, 'decision'))
    const row = await entries().findOne({ _id: a.id })

    expect(row).toMatchObject({ text: '', words: [], hashes: [`sealed:${a.id}`], sealed: true })
    expect(b.id).not.toBe(a.id)
    expect(
      (await listSealed(as(ana), loja._id)).map((n) => n.id).sort((x, y) => x.localeCompare(y)),
    ).toEqual([a.id, b.id].sort((x, y) => x.localeCompare(y)))
    expect(await listSealed(as(bia), loja._id)).toEqual([])
    expect(await listNotes(store, as(bia), loja._id)).toEqual([])
    expect(await listNotes(store, as(ana), loja._id)).toEqual([])
  })

  test('the app names a new entry, bound into its sealed bytes, once', async () => {
    const loja = await project()
    const id = randomUUID()
    const [caio, duda] = [new ObjectId().toHexString(), new ObjectId().toHexString()]

    await moveEpoch(as(caio), null, K1)
    await moveEpoch(as(duda), null, K1)
    expect((await createSealed(store, as(caio), loja._id, { ...sealed(), id })).id).toBe(id)
    expect(await status(createSealed(store, as(caio), loja._id, { ...sealed(), id }))).toBe(409)
    expect(await status(createSealed(store, as(duda), loja._id, { ...sealed(), id }))).toBe(409)
    expect(await entries().countDocuments({ _id: id, authorId: caio })).toBe(1)
  })

  test("a sealed note never reaches a turn, not even its author's", async () => {
    const loja = await project()
    const epoch = await keyState(as(ana))

    if (epoch.keyId !== K1) await moveEpoch(as(ana), epoch.keyId, K1)
    const hidden: SealedInput = {
      kind: 'note',
      ciphertext: Buffer.from('nota só eu cifrada').toString('base64'),
      nonce: Buffer.from('twelve bytes').toString('base64'),
      keyId: K1,
      alg: 'A256GCM',
    }

    await createSealed(store, as(ana), loja._id, hidden)
    await createNote(store, as(ana), loja._id, { kind: 'note', text: 'Nota da equipe.' })
    const before = config.projectNotes

    config.projectNotes = true
    try {
      const block = await projectBlock({
        userId: ana,
        teamId: team,
        sessionId: randomUUID(),
        generalAccess: 'none',
        mexericaProjectId: loja._id,
      })

      expect(block).toContain('- Note: Nota da equipe.')
      expect(block.match(/^- (?:Note|Decision): .*$/gmu)).toEqual(['- Note: Nota da equipe.'])
      expect(block).not.toContain(hidden.ciphertext)
      expect(block).not.toContain(hidden.keyId)
      expect(block).not.toContain(hidden.nonce)
      expect(block).not.toContain('A256GCM')
      expect(block).not.toContain('nota só eu cifrada')
    } finally {
      config.projectNotes = before
    }
  })

  test('a rotation is a compare and swap, and an old key goes only when nothing uses it', async () => {
    const loja = await project()
    const me = as(bia)

    await moveEpoch(me, null, K1)
    expect(await status(moveEpoch(me, null, K2))).toBe(409)
    const note = await createSealed(store, me, loja._id, sealed())

    await moveEpoch(me, K1, K2)
    expect(await status(moveEpoch(me, K1, K2))).toBe(409)
    // A device still on the old key is told to read the keyring again.
    expect(await status(createSealed(store, me, loja._id, sealed(K1)))).toBe(409)
    expect(await status(updateSealed(me, note.id, 1, sealed(K1)))).toBe(409)
    expect((await keyState(me)).entries).toEqual({ [K1]: 1 })
    expect(await status(deleteSealedByKey(me, K2))).toBe(409)
    const moved = await updateSealed(me, note.id, 1, sealed(K2))

    expect(moved).toMatchObject({ keyId: K2, version: 2 })
    expect(await status(updateSealed(me, note.id, 1, sealed(K2)))).toBe(409)
    expect(await keyState(me)).toEqual({ keyId: K2, entries: { [K2]: 1 } })
  })

  test('unreadable notes, forgetting, departure and a private project of someone else', async () => {
    const loja = await project()
    const hidden = await project('private')
    const me = as(ana)
    const state = await keyState(me)
    const old = await createSealed(store, me, loja._id, sealed(state.keyId ?? K1))

    await moveEpoch(me, state.keyId, 'key-three-03')
    expect(await deleteSealedByKey(me, state.keyId ?? K1)).toMatchObject({
      deleted: expect.any(Number),
    })
    expect(await entries().findOne({ _id: old.id })).toBeNull()
    // The deletion leaves a trace without content: when, which key and how many.
    const trace = (await keyEpochs().findOne({ _id: `${team}:${ana}` }))?.deletions?.at(-1)

    expect(trace).toMatchObject({ keyId: state.keyId ?? K1, count: expect.any(Number) })
    expect(trace?.at).toBeInstanceOf(Date)
    expect(Object.keys(trace ?? {}).sort((x, y) => x.localeCompare(y))).toEqual([
      'at',
      'count',
      'keyId',
    ])
    // Deleting a key no note uses leaves no trace.
    const traces = (await keyEpochs().findOne({ _id: `${team}:${ana}` }))?.deletions?.length

    expect(await deleteSealedByKey(me, 'key-never-used')).toEqual({ deleted: 0 })
    expect((await keyEpochs().findOne({ _id: `${team}:${ana}` }))?.deletions?.length).toBe(traces)
    const kept = await createSealed(store, me, loja._id, sealed('key-three-03'))

    await deleteSealed(me, kept.id)
    expect(await entries().findOne({ _id: kept.id })).toBeNull()
    expect(await status(createSealed(store, as(bia), hidden._id, sealed(K2)))).toBe(404)
    await createSealed(store, me, loja._id, sealed('key-three-03'))
    await dropSealedOnDeparture(team, ana)
    expect(await entries().countDocuments({ teamId: team, authorId: ana, audience: 'me' })).toBe(0)
    expect(await keyState(me)).toEqual({ keyId: null, entries: {} })
  })
})
