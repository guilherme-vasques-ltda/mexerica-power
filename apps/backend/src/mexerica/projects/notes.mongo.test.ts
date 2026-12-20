import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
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
const duda = new ObjectId().toHexString()
const eva = new ObjectId().toHexString()
const people = [ana, bia, caio, duda, eva]
const at = new Date('2026-12-13T02:00:00Z')
const taskFor = (userId: string, projectId: string, over: Record<string, unknown> = {}) => ({
  userId,
  teamId: team,
  sessionId: randomUUID(),
  generalAccess: 'none' as const,
  mexericaProjectId: projectId,
  ...over,
})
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
    await users().insertMany(
      people.map((id, index) => ({
        _id: new ObjectId(id),
        email: `person${String(index)}@example.test`,
        name: `Person ${String(index)}`,
        username: `person${String(index)}`,
        avatarURL: '',
        language: 'pt-BR',
        createdAt: at,
        updatedAt: at,
      })),
    )
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Loja team',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      members: [
        { userId: new ObjectId(ana), role: 'ADMINISTRATOR', joinedAt: at },
        { userId: new ObjectId(bia), role: 'EDITOR', joinedAt: at },
        { userId: new ObjectId(caio), role: 'VIEWER', joinedAt: at },
        { userId: new ObjectId(duda), role: 'ADMINISTRATOR', joinedAt: at },
        { userId: new ObjectId(eva), role: 'EDITOR', joinedAt: at, deletedAt: at },
      ],
      createdAt: at,
      updatedAt: at,
    })
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await entries().deleteMany({ teamId: team })
    await teams().deleteOne({ _id: new ObjectId(team) })
    await users().deleteMany({ _id: { $in: people.map((id) => new ObjectId(id)) } })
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

  test('a team note reaches a private task only from its readers or whoever edits the project now', async () => {
    const loja = await made()

    await createNote(store, as(ana), loja._id, { kind: 'note', text: 'Nota da Ana.' })
    await createNote(store, as(bia), loja._id, { kind: 'note', text: 'Nota da Bia.' })
    await createNote(store, as(duda, 'ADMINISTRATOR'), loja._id, {
      kind: 'note',
      text: 'Nota da Duda.',
    })
    await createNote(store, as(eva, 'EDITOR'), loja._id, { kind: 'note', text: 'Nota da Eva.' })
    const before = config.projectNotes

    config.projectNotes = true
    try {
      const fromAna = await projectBlock(taskFor(ana, loja._id))

      expect(fromAna).toContain('Nota da Ana.')
      expect(fromAna).toContain('Nota da Duda.')
      expect(fromAna).not.toContain('Nota da Bia.')
      expect(fromAna).not.toContain('Nota da Eva.')

      const fromBia = await projectBlock(taskFor(bia, loja._id))

      expect(fromBia).toContain('Nota da Bia.')
      expect(fromBia).toContain('Nota da Ana.')
      expect(fromBia).toContain('Nota da Duda.')

      const fromCaio = await projectBlock(taskFor(caio, loja._id))

      expect(fromCaio).not.toContain('Nota da Bia.')
      expect(fromCaio).toContain('Nota da Duda.')
      expect(await projectBlock({ ...taskFor(caio, loja._id), participantIds: [bia] })).toContain(
        'Nota da Bia.',
      )
    } finally {
      config.projectNotes = before
    }
  })

  test('an edit by the creator lets a colleague note into another person task', async () => {
    const loja = await made()
    const note = await createNote(store, as(bia), loja._id, {
      kind: 'note',
      text: 'Rascunho da Bia.',
    })
    const before = config.projectNotes

    config.projectNotes = true
    try {
      expect(await projectBlock(taskFor(caio, loja._id))).not.toContain('Rascunho da Bia.')
      await changeNote(store, as(ana), loja._id, note.id, 1, {
        kind: 'note',
        text: 'Revisado pela Ana.',
      })
      expect(await projectBlock(taskFor(caio, loja._id))).toContain('Revisado pela Ana.')
    } finally {
      config.projectNotes = before
    }
  })
})
