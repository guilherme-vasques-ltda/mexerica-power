import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { entries } from '@/mexerica/notebooks/store'

import {
  NOTE_LIMITS,
  changeNote,
  createNote,
  listNotes,
  noteTarget,
  removeProjectNotes,
} from './notes'
import { projectBlock } from './prompt'
import { mongoProjectStore as store, projects } from './store'

import type { ProjectDoc } from './schema'
import type { ProjectActor } from './service'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const caio = new ObjectId().toHexString()
const at = new Date('2026-12-13T02:00:00Z')
const as = (userId: string, role: ProjectActor['role'] = 'EDITOR'): ProjectActor => ({
  teamId: team,
  userId,
  role,
})

function project(over: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    _id: randomUUID(),
    teamId: team,
    name: 'Loja',
    folder: `loja-${randomUUID().slice(0, 8)}`,
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ana,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    ...over,
  }
}

async function made(over: Partial<ProjectDoc> = {}) {
  const doc = project(over)

  await store.insert(doc)

  return doc
}

const status = async (work: Promise<unknown>) =>
  work.then(
    () => 200,
    (error: { status?: number }) => error.status ?? 500,
  )

describe.skipIf(!mongoEnabled)('project notes in Mongo', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await entries().deleteMany({ teamId: team })
    await closeDb()
  })

  test('everyone who sees a team project reads and writes its notes; nobody else hears of them', async () => {
    const loja = await made()
    const hidden = await made({ visibility: 'private' })
    const note = await createNote(store, as(ana), loja._id, {
      kind: 'decision',
      text: 'A API calcula o desconto.',
    })

    expect(note).toMatchObject({ kind: 'decision', version: 1, authorId: ana, canManage: true })
    expect((await listNotes(store, as(bia), loja._id)).map((n) => n.text)).toEqual([
      'A API calcula o desconto.',
    ])
    expect(await listNotes(store, as(bia), loja._id, 'desconto')).toHaveLength(1)
    expect(await status(listNotes(store, as(bia), hidden._id))).toBe(404)
    expect(await status(createNote(store, as(bia), hidden._id, { kind: 'note', text: 'x' }))).toBe(
      404,
    )
    expect(
      await status(createNote(store, as(caio, 'VIEWER'), loja._id, { kind: 'note', text: 'y' })),
    ).toBe(403)
  })

  test('a members project follows its list at the moment of reading', async () => {
    const shared = await made({ visibility: 'members', memberIds: [bia] })

    await createNote(store, as(ana), shared._id, { kind: 'note', text: 'Só para a Bia e a Ana.' })
    expect(await listNotes(store, as(bia), shared._id)).toHaveLength(1)
    await store.update(team, shared._id, 1, { memberIds: [] }, at)
    expect(await status(listNotes(store, as(bia), shared._id))).toBe(404)
  })

  test('only its author or someone who edits the project changes a note, over the version read', async () => {
    const loja = await made()
    const note = await createNote(store, as(bia), loja._id, { kind: 'note', text: 'Use pnpm.' })

    expect(
      await status(
        changeNote(store, as(caio), loja._id, note.id, 1, { kind: 'note', text: 'Use npm.' }),
      ),
    ).toBe(403)
    const edited = await changeNote(store, as(ana, 'ADMINISTRATOR'), loja._id, note.id, 1, {
      kind: 'note',
      text: 'Use pnpm 9.',
    })

    expect(edited).toMatchObject({ item: { text: 'Use pnpm 9.', version: 2 } })
    expect(await status(changeNote(store, as(bia), loja._id, note.id, 1, 'forget'))).toBe(409)
    expect(await changeNote(store, as(bia), loja._id, note.id, 2, 'forget')).toEqual({ ok: true })
    expect(await listNotes(store, as(bia), loja._id)).toHaveLength(0)
    expect(await listNotes(store, as(bia), loja._id, '', 'forgotten')).toHaveLength(1)
    expect(await changeNote(store, as(bia), loja._id, note.id, 3, 'purge')).toEqual({ ok: true })
    const purged = await entries().findOne({ _id: note.id })

    expect(purged?.text).toBeUndefined()
    expect(purged?.purged).toBe(true)
    // The same text cannot come back once purged.
    expect(
      await status(createNote(store, as(bia), loja._id, { kind: 'note', text: 'use PNPM 9' })),
    ).toBe(409)
  })

  test('credentials, the limits and a deleted project', async () => {
    const loja = await made()

    expect(
      await status(
        createNote(store, as(ana), loja._id, {
          kind: 'note',
          text: 'token ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        }),
      ),
    ).toBe(400)
    for (let i = 0; i < NOTE_LIMITS.perKind; i++)
      await createNote(store, as(ana), loja._id, { kind: 'decision', text: `Decisão ${String(i)}` })
    expect(
      await status(createNote(store, as(ana), loja._id, { kind: 'decision', text: 'Mais uma' })),
    ).toBe(409)
    await removeProjectNotes(team, loja._id)
    expect(await entries().countDocuments({ target: noteTarget(loja._id) })).toBe(0)
  })

  test('a private task of someone who sees the project gets its notes, only with the flag on', async () => {
    const loja = await made({ visibility: 'members', memberIds: [bia] })

    await createNote(store, as(ana), loja._id, { kind: 'decision', text: 'Desconto na API.' })
    const task = {
      userId: ana,
      teamId: team,
      sessionId: randomUUID(),
      generalAccess: 'none' as const,
      mexericaProjectId: loja._id,
    }
    const before = config.projectNotes

    try {
      config.projectNotes = false
      expect(await projectBlock(task)).not.toContain('Desconto na API.')
      config.projectNotes = true
      expect(await projectBlock(task)).toContain('- Decision: Desconto na API.')
      expect(await projectBlock({ ...task, participantIds: [caio] })).not.toContain('Desconto')
      expect(await projectBlock({ ...task, generalAccess: 'view' })).not.toContain('Desconto')
      expect(await projectBlock({ ...task, avatar: '05-rembrandt' })).not.toContain('Desconto')
    } finally {
      config.projectNotes = before
    }
  })
})
