import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teamMemories } from '@/lib/agent/memory-native/store/shared'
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
import { prepareDecision } from './decision-preview'
import { decisionView } from './decision-store'
import { matchesDeadline, privateDecisionDeadline } from '@/mexerica/mail/follow-up-decision'
import { agentConversations } from '@/lib/agent/db'
import { projectBlock, projectDecisionContext } from './prompt'
import { mongoProjectStore as store, projects } from './store'

import type { DecisionProposal } from './decision'
import type { DecisionPreview } from './decision-preview'
import type { FollowUp } from '@/mexerica/mail/follow-up-policy'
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
    await agentConversations().deleteMany({ teamId: team })
    await teamMemories().deleteMany({ teamId: team })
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

  test('preserves and explicitly removes conditions, deduplicates, restores and protects history', async () => {
    const project = await made({ visibility: 'members', memberIds: [duda] })
    const edit = (proposal: DecisionProposal, actor = as(ana)) =>
      prepareDecision(actor, project._id, proposal, enabled)
    const save = async (proposal: DecisionProposal, actor = as(ana)) => {
      const before = preview(await edit(proposal, actor))

      return prepareDecision(actor, project._id, proposal, enabled, before.receipt)
    }
    const first = await save(initial())
    const id = first.id!
    const proposal = campaign([publicOf('Sul')])
    const pending = preview(await edit(proposal, as(duda)))

    expect(pending.omitted).toEqual(['budget', 'deadline'])
    const repeated = campaign([
      {
        action: 'set',
        condition: { key: randomUUID(), kind: 'text', label: 'Público', value: 'Brasil' },
      },
      {
        action: 'set',
        condition: { key: randomUUID(), kind: 'text', label: 'Verba', value: 'R$ 300' },
      },
    ])

    expect(await edit(repeated)).toMatchObject({ status: 'unchanged', current: { version: 1 } })
    expect((await decisionView(as(ana), project._id, id)).current.text).toContain('Brasil')
    await expect(
      prepareDecision(as(duda), project._id, proposal, () => false, pending.receipt),
    ).rejects.toMatchObject({ status: 404 })
    expect(
      await prepareDecision(as(duda), project._id, proposal, enabled, pending.receipt),
    ).toMatchObject({ status: 'saved', current: { version: 2 } })
    expect(
      await prepareDecision(as(duda), project._id, proposal, enabled, pending.receipt),
    ).toMatchObject({ status: 'unchanged', current: { version: 2 } })
    await save(campaign([{ action: 'remove', key: 'budget' }]))
    expect((await decisionView(as(ana), project._id, id)).current.text).not.toContain('R$ 300')
    const result = await save({
      action: 'restore',
      decisionId: id,
      subject: 'Campanha',
      reason: 'Voltar ao combinado',
      restoreVersion: 1,
    })

    expect(result).toMatchObject({ status: 'saved', current: { version: 4, restoredFrom: 1 } })
    const detail = await decisionView(as(ana), project._id, id, true)

    expect(detail.history?.map((entry) => entry.version)).toEqual([3, 2, 1])
    expect(detail.history?.[1]?.authorId).toBe(duda)
    expect(detail.current.text).toContain('R$ 300')
    const one = campaign([publicOf('Sul')])
    const two = campaign([publicOf('Norte')])
    const a = preview(await edit(one))
    const b = preview(await edit(two, as(duda)))
    const race = await Promise.all([
      prepareDecision(as(ana), project._id, one, enabled, a.receipt),
      prepareDecision(as(duda), project._id, two, enabled, b.receipt),
    ])

    expect(race.map((entry) => entry.status).sort((a, b) => a.localeCompare(b))).toEqual([
      'preview',
      'saved',
    ])
    await store.update(team, project._id, project.revision, { memberIds: [] }, at)
    await expect(decisionView(as(duda), project._id, id, true)).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      prepareDecision(as(duda), project._id, two, enabled, b.receipt),
    ).rejects.toMatchObject({ status: 404 })
    const homonym = await made()

    await expect(decisionView(as(ana), homonym._id, id)).rejects.toMatchObject({ status: 404 })
    await expect(
      changeNote(store, as(ana), project._id, id, 5, { kind: 'note', text: 'Bypass' }),
    ).rejects.toMatchObject({ status: 409 })
    await changeNote(store, as(ana), project._id, id, 5, 'forget')
    await expect(decisionView(as(ana), project._id, id, true)).rejects.toMatchObject({
      status: 404,
    })
    await changeNote(store, as(ana), project._id, id, 6, 'purge')
    expect(await entries().findOne({ _id: id })).not.toHaveProperty('decisionHistory')
  })

  test('two authorized agents use the current project decision and only a private reply sees a deadline mismatch', async () => {
    const project = await made({ visibility: 'members', memberIds: [duda] })
    const other = await made()
    const save = async (proposal: DecisionProposal) => {
      const ready = preview(await prepareDecision(as(ana), project._id, proposal, enabled))

      return prepareDecision(as(ana), project._id, proposal, enabled, ready.receipt)
    }
    const first = await save(initial())
    const task = taskFor(ana, project._id)

    await agentConversations().insertOne({
      ...task,
      title: 'Project work',
      createdAt: at,
      updatedAt: at,
    } as never)
    expect(await projectBlock(task)).not.toContain('R$ 300')
    expect(await projectDecisionContext(team, task.userId, task.sessionId)).toBe('')
    const currentPolicy = new ObjectId()
    const previousPolicy = new ObjectId()

    await teamMemories().insertMany(
      [
        { id: currentPolicy, status: 'active' as const, title: 'Toda campanha usa público Brasil' },
        { id: previousPolicy, status: 'superseded' as const, title: 'Usar somente público Norte' },
      ].map(({ id, status, title }) => ({
        _id: id,
        teamId: team,
        lineageId: currentPolicy.toHexString(),
        status,
        revision: id === currentPolicy ? 2 : 1,
        gene: { title, investigationPath: [], triggerSignals: [], traps: [], doNotUseWhen: [] },
        capsules: [],
        createdAt: at,
        updatedAt: at,
        createdBy: ana,
        updatedBy: ana,
      })),
    )
    const bots = [ana, duda].map((userId) => ({
      ...taskFor(userId, project._id),
      avatar: '05-rembrandt',
      title: 'Project assistant',
      createdAt: at,
      updatedAt: at,
    }))

    for (const bot of bots) {
      await agentConversations().insertOne(bot as never)
      const context = await projectDecisionContext(team, bot.userId, bot.sessionId)

      expect(context).toContain('within the standing project instructions and rules')
      expect(context).toContain('R$ 300')
      expect(context).toContain('Toda campanha usa público Brasil')
      expect(context).not.toContain('Usar somente público Norte')
    }
    await agentConversations().updateOne(
      { sessionId: bots[1]!.sessionId },
      { $set: { mexericaProjectId: other._id } },
    )
    expect(await projectDecisionContext(team, duda, bots[1]!.sessionId)).not.toContain('R$ 300')
    await agentConversations().updateOne(
      { sessionId: bots[0]!.sessionId },
      { $set: { public: true } },
    )
    expect(await projectDecisionContext(team, ana, bots[0]!.sessionId)).not.toContain('R$ 300')
    const watch = {
      mode: 'reply',
      dueAt: '2027-01-16T02:30:00Z',
      timeZone: 'America/Sao_Paulo',
      nextAt: '2027-01-16T03:30:00Z',
      decisionLink: { projectId: project._id, decisionId: first.id!, version: 1 },
    } as FollowUp

    expect(await privateDecisionDeadline(as(duda), watch)).not.toHaveProperty('decisionNeedsReview')
    await save(campaign([publicOf('Sul')]))
    await agentConversations().updateOne(
      { sessionId: bots[0]!.sessionId },
      { $set: { public: false } },
    )
    const conflicting = await projectDecisionContext(team, ana, bots[0]!.sessionId)

    expect(conflicting).toContain('Público: Sul')
    expect(conflicting).toContain('Toda campanha usa público Brasil')
    expect(conflicting).toContain('ask the person to review')
    expect(await teamMemories().countDocuments({ teamId: team })).toBe(2)
    expect(await privateDecisionDeadline(as(duda), watch)).not.toHaveProperty('decisionNeedsReview')
    await save(campaign([deadline('2027-01-16')]))
    expect(await privateDecisionDeadline(as(duda), watch)).toMatchObject({
      decisionNeedsReview: true,
    })
    await save(campaign([{ key: 'deadline', action: 'remove' }]))
    expect(await privateDecisionDeadline(as(duda), watch)).toMatchObject({
      decisionNeedsReview: true,
    })
    await store.update(team, project._id, project.revision, { memberIds: [] }, at)
    expect(await privateDecisionDeadline(as(duda), watch)).toBeUndefined()
  })
})

function campaign(
  conditions: Extract<DecisionProposal, { action: 'edit' }>['conditions'] = [],
): DecisionProposal {
  return { action: 'edit', subject: 'Campanha', reason: 'Planejamento da campanha', conditions }
}

const publicOf = (value: string) =>
  ({
    action: 'set',
    condition: { kind: 'text', key: 'audience', label: 'Público', value },
  }) as const
const deadline = (date: string) =>
  ({
    action: 'set',
    condition: { kind: 'deadline', key: 'deadline', label: 'Prazo', value: { kind: 'date', date } },
  }) as const
const initial = () =>
  campaign([
    publicOf('Brasil'),
    { action: 'set', condition: { kind: 'text', key: 'budget', label: 'Verba', value: 'R$ 300' } },
    deadline('2027-01-15'),
  ])
const enabled = () => true

function preview(value: DecisionPreview) {
  if (value.status !== 'preview') throw new Error('Expected confirmation preview')

  return value
}

test('compares a date in the watch timezone and an instant at its absolute time', () => {
  expect(
    matchesDeadline(
      { kind: 'date', date: '2027-01-15' },
      '2027-01-16T02:30:00Z',
      'America/Sao_Paulo',
    ),
  ).toBe(true)
  expect(matchesDeadline({ kind: 'date', date: '2027-01-15' }, '2027-01-16T02:30:00Z', 'UTC')).toBe(
    false,
  )
  expect(
    matchesDeadline(
      { kind: 'instant', instant: '2027-01-15T23:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      '2027-01-16T02:30:00Z',
      'UTC',
    ),
  ).toBe(true)
})
