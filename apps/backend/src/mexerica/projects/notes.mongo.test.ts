// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { driveToolModule } from '../drive/tools'
import { preview as previewSelection } from '../wiki-source'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teamMemories } from '@/lib/agent/memory-native/store/shared'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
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

  test('an internal human job can consult both Wikis only while its project audience is live', async () => {
    const project = await made({ visibility: 'members', memberIds: [bia] })
    const room = {
      ...taskFor(bia, project._id),
      metadata: { source: 'app' as const },
      title: 'Consult both',
      firstMessage: '',
      messageCount: 1,
      createdAt: at,
      lastActiveAt: at,
      claudeCodePreviewContext: {
        activeTurnKey: 'turn',
        activeTurnOrigin: 'user' as const,
        activeTurnHuman: true as const,
      },
    }
    const { sessionId } = room
    const turn = {
      teamId: team,
      userId: bia,
      sessionId,
      turnKey: 'turn',
      turnHuman: true,
      turnOrigin: 'user' as const,
      locale: 'en',
    }
    const flags = { projectNotes: config.projectNotes, wikiReferences: config.wikiReferences }
    let channels: string[] | null = []
    const open = (ctx = turn) =>
      driveToolModule(ctx, { enabled: () => true, channels: async () => channels })

    await agentConversations().insertOne(room)
    try {
      config.projectNotes = true
      config.wikiReferences = true
      await createNote(store, as(ana), project._id, {
        kind: 'decision',
        text: 'Devolução no piloto',
      })
      await createNote(store, as(ana), (await made())._id, {
        kind: 'decision',
        text: 'Devolução elsewhere',
      })
      const module = await open()
      const tools = module.handlers(turn)

      expect(Object.keys(tools)).toEqual(['wiki_search', 'wiki_read', 'project_wiki_search'])
      const directions = JSON.stringify(module.definitions)

      expect(directions).toContain('Never infer policy from a title')
      expect(directions).toContain('Reviewing a citation does not publish')
      expect(directions).toContain('Do not try other windows, accounts or files')
      expect(module.handlers({ ...turn, turnKey: 'another' })).toEqual({})
      expect(
        (await tools.project_wiki_search!({ query: 'devolucao' })).structuredContent,
      ).toMatchObject({
        entries: [{ kind: 'decision', text: 'Devolução no piloto' }],
      })
      const proposal = initial()
      const pending = preview(await prepareDecision(as(ana), project._id, proposal, enabled))

      await prepareDecision(as(ana), project._id, proposal, enabled, pending.receipt)
      expect(await projectBlock(room)).not.toContain('Campanha')
      const confirmed = await tools.project_wiki_search!({ query: 'Campanha' })

      expect(confirmed.structuredContent).toMatchObject({
        entries: [{ kind: 'decision', text: expect.stringContaining('Brasil') }],
      })
      expect((await tools.project_wiki_search!({ projectId: 'other' })).isError).toBe(true)
      expect((await tools.wiki_read!({ id: 'page', version: 2 })).isError).toBe(true)
      expect((await open({ ...turn, turnHuman: false })).definitions).toEqual([])
      channels = ['outside']
      expect((await tools.wiki_search!({})).isError).toBe(true)
      channels = null
      expect((await open()).definitions).toEqual([])
      channels = []
      const denied = async () => {
        expect((await open()).definitions).toEqual([])
        expect((await tools.project_wiki_search!({})).isError).toBe(true)
        expect((await tools.wiki_read!({ id: 'page' })).isError).toBe(true)
      }

      config.projectNotes = false
      await denied()
      config.projectNotes = true
      config.wikiReferences = false
      await denied()
      config.wikiReferences = true
      expect((await open({ ...turn, teamId: randomUUID() })).definitions).toEqual([])
      expect((await open({ ...turn, userId: ana })).definitions).toEqual([])
      for (const change of [
        { public: true },
        { external: 'slack' as const },
        { guestAgentIds: ['guest'] },
        { botTopicOf: 'topic' },
        { participantIds: [eva] },
        { participantIds: [caio] },
        { projectBotId: 'restricted' },
        { parentSessionId: 'parent' },
        { archivedAt: at },
      ]) {
        await agentConversations().updateOne({ sessionId }, { $set: change })
        await denied()
        await agentConversations().updateOne(
          { sessionId },
          { $unset: { [Object.keys(change)[0]!]: '' } },
        )
      }
      expect((await open()).definitions).toHaveLength(3)
      await projects().updateOne({ _id: project._id }, { $set: { memberIds: [] } })
      await denied()
    } finally {
      Object.assign(config, flags)
      await agentConversations().deleteOne({ sessionId })
    }
  })

  test('an edit from a previous server invalidates a review, even after a metadata-only change', async () => {
    const p = await made()
    const actor = as(ana)
    const draft = { kind: 'decision' as const, text: '14 days' }
    const decision = await createNote(store, actor, p._id, draft)
    const note = await createNote(store, actor, p._id, {
      kind: 'note',
      text: 'Guide',
      references: [{ id: decision.id, revision: 1 }],
    })

    await changeNote(store, actor, p._id, decision.id, 1, {
      ...draft,
      references: [{ id: note.id, revision: 1 }],
    })
    const current = async () =>
      (await listNotes(store, actor, p._id)).find((n) => n.id === decision.id)

    expect((await current())?.contentRevision).toBe(1)
    await entries().updateOne(
      { _id: decision.id },
      { $set: { text: '30 days' }, $inc: { version: 1 } },
    )
    expect((await current())?.contentRevision).toBe(3)
    await changeNote(store, actor, p._id, note.id, 1, {
      kind: 'note',
      text: note.text,
      references: [{ id: decision.id, revision: 3 }],
    })
    await changeNote(store, actor, p._id, decision.id, 3, {
      ...draft,
      text: '30 days',
      references: [],
    })
    expect((await current())?.contentRevision).toBe(3)
  })

  test('capturing an internal task requires every project reader, with fresh proof on save and read', async () => {
    const project = await made({ visibility: 'members', memberIds: [bia] })
    const room = {
      ...taskFor(ana, project._id),
      participantIds: [bia],
      title: 'pilot',
      firstMessage: '',
      messageCount: 1,
      createdAt: at,
      lastActiveAt: at,
    }
    const { sessionId } = room
    const messageId = randomUUID()
    const text = 'A'.repeat(501)
    const actor = as(ana)
    const message = { sessionId, messageId, text }

    await agentConversations().insertOne(room)
    await agentMessages().insertOne({
      sessionId,
      messageId,
      index: 0,
      userId: ana,
      role: 'user',
      parts: [{ type: 'text', text }],
      createdAt: at,
      updatedAt: at,
    })
    try {
      const receipt = await previewSelection(actor, message)

      expect(receipt.company).toBeUndefined()
      expect(receipt.project?.id).toBe(project._id)
      const input = { kind: 'note' as const, text, capture: receipt.project!.capture }
      const parent = await createNote(store, actor, project._id, input)

      expect((await createNote(store, actor, project._id, input)).id).toEqual(parent.id)
      expect((await listNotes(store, as(bia), project._id))[0]).toMatchObject({
        text,
        source: { edited: false },
      })
      const appendix = { ...input, text: text + ' plus' }

      await changeNote(store, actor, project._id, parent.id, 1, {
        ...appendix,
        capture: (await previewSelection(actor, message)).project!.capture,
      })
      await agentConversations().updateOne({ sessionId }, { $set: { participantIds: [] } })
      expect((await previewSelection(actor, message)).project).toBeUndefined()
      expect(
        await status(createNote(store, actor, project._id, { ...input, text: 'changed' })),
      ).toBe(404)
      expect((await listNotes(store, as(bia), project._id))[0]).not.toHaveProperty('source')
    } finally {
      await agentConversations().deleteOne({ sessionId })
      await agentMessages().deleteOne({ sessionId, messageId })
    }
  })

  test('cross-project links fail and confirming a decision leaves text attribution and revision alone', async () => {
    const project = await made()
    const other = await made()
    const actor = as(ana)
    const note = await createNote(store, as(bia), project._id, {
      text: 'Keep the guide current',
      kind: 'note',
    })
    const decision = await createNote(store, actor, project._id, {
      text: '14 days',
      kind: 'decision',
      references: [{ id: note.id, revision: 1 }],
    })
    const ref = { id: decision.id, revision: 1 }
    const input = { text: note.text, kind: note.kind, references: [ref, ref] }

    expect(await status(createNote(store, actor, other._id, input))).toBe(409)
    await changeNote(store, actor, project._id, note.id, 1, input)
    await changeNote(store, actor, project._id, decision.id, 1, {
      kind: 'decision',
      text: '30 days',
    })
    const source = await entries().findOne({ _id: note.id })

    expect(source).toMatchObject({
      editorId: bia,
      version: 2,
      contentRevision: 1,
      references: [ref],
    })
    const notes = await listNotes(store, actor, project._id)

    expect(notes.find((n) => n.id === decision.id)).toMatchObject({
      contentRevision: 2,
      references: [{ id: note.id, revision: 1 }],
    })
    expect(
      await status(
        changeNote(store, actor, project._id, note.id, 2, {
          ...input,
          references: [{ ...ref, revision: 3 }],
        }),
      ),
    ).toBe(409)
    await changeNote(store, actor, project._id, note.id, 2, {
      ...input,
      references: [{ ...ref, revision: 2 }],
    })
    expect(await entries().findOne({ _id: note.id })).toMatchObject({
      editorId: bia,
      updatedAt: source!.updatedAt,
      contentRevision: 1,
    })
    await changeNote(store, actor, project._id, decision.id, 2, 'forget')
    expect((await listNotes(store, actor, project._id))[0]).toMatchObject({ references: [] })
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
    // Eva wrote this note before leaving. She can no longer write it now.
    const old = { kind: 'note' as const, text: 'Nota da Eva.' }

    expect(await status(createNote(store, as(eva), loja._id, old))).toBe(404)
    const prior = await createNote(store, as(ana), loja._id, old)

    await entries().updateOne({ _id: prior.id }, { $set: { authorId: eva, editorId: eva } })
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

  test('reviewing a citation cannot edit a confirmed decision and tracks only its current version', async () => {
    const project = await made()
    const actor = as(ana)
    const confirm = async (proposal: DecisionProposal) => {
      const pending = preview(await prepareDecision(actor, project._id, proposal, enabled))

      return prepareDecision(actor, project._id, proposal, enabled, pending.receipt)
    }
    const decision = await confirm(initial())
    const id = decision.id!
    const input = { kind: 'note' as const, text: 'Check conditions' }
    const note = await createNote(store, actor, project._id, {
      ...input,
      references: [{ id, revision: 1 }],
    })

    await confirm(campaign([publicOf('Sul')]))
    const rows = await listNotes(store, actor, project._id)
    const current = rows.find((row) => row.id === id)!

    expect(current).toMatchObject({ structured: true, contentRevision: 2 })
    expect(current).not.toHaveProperty('decisionHistory')
    expect(rows.find((row) => row.id === note.id)).toMatchObject({
      references: [{ id, revision: 1 }],
    })
    await expect(
      changeNote(store, actor, project._id, id, 2, {
        kind: 'decision',
        text: current.text,
        references: [{ id: note.id, revision: 1 }],
      }),
    ).rejects.toMatchObject({ status: 409 })
    await changeNote(store, actor, project._id, note.id, 1, {
      ...input,
      references: [{ id, revision: 2 }],
    })
    expect((await decisionView(actor, project._id, id, true)).current.version).toBe(2)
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

  test('two private project conversations receive only the complete current revision after a condition is removed', async () => {
    const project = await made({ visibility: 'members', memberIds: [duda] })
    const save = async (proposal: DecisionProposal, actor = as(ana)) => {
      const ready = preview(await prepareDecision(actor, project._id, proposal, enabled))

      return prepareDecision(actor, project._id, proposal, enabled, ready.receipt)
    }
    const decision = await save(initial())
    const bots = [ana, duda].map((userId) => ({
      ...taskFor(userId, project._id),
      avatar: '05-rembrandt',
      title: 'Project assistant',
      firstMessage: '',
      messageCount: 0,
      createdAt: at,
      lastActiveAt: at,
    }))

    await agentConversations().insertMany(bots)
    const [first, second] = bots as [(typeof bots)[number], (typeof bots)[number]]
    const context = (bot: typeof first) => projectDecisionContext(team, bot.userId, bot.sessionId)
    const previous = await context(second)
    const source = `/teams/${team}/projects/${project._id}/wiki/${decision.id!}`

    expect(await context(first)).toBe(previous)
    expect(previous).toContain('Público: Brasil')
    expect(previous).toContain('Verba: R$ 300')
    const summary = {
      type: 'text',
      text: `Conversation summary: saved the old revision at ${source}. Público: Brasil. Verba: R$ 300.`,
    }

    await agentMessages().insertOne({
      sessionId: second.sessionId,
      userId: second.userId,
      index: 0,
      messageId: 'summary',
      role: 'assistant',
      parts: [summary],
      createdAt: at,
      updatedAt: at,
    })

    try {
      await save({
        ...campaign([publicOf('Sul'), { key: 'budget', action: 'remove' }]),
        reason: 'A verba anterior de R$ 300 foi retirada.',
      })

      for (const bot of bots) {
        const current = await context(bot)

        expect(current).toContain(source)
        expect(current).toContain('"version":2')
        expect(current).toContain('Público: Sul')
        expect(current).toContain('Prazo: 2027-01-15')
        expect(current).toContain('this entire revision replaces the earlier ones')
        expect(current).not.toContain('Público: Brasil')
        expect(current).not.toContain('R$ 300')
      }
      const external = { kind: 'slack', channelId: 'fake' }

      await agentConversations().updateOne({ sessionId: second.sessionId }, {
        $set: { external },
      } as never)
      expect(await context(second)).toBe('')
      await agentConversations().updateOne(
        { sessionId: second.sessionId },
        { $unset: { external: '' } },
      )
      expect(
        await projectDecisionContext(new ObjectId().toHexString(), second.userId, second.sessionId),
      ).toBe('')
      const revoked = await store.update(team, project._id, project.revision, { memberIds: [] }, at)
      const unavailable = await context(second)

      expect(unavailable).toContain('treat the decision as unverified')
      expect(unavailable).not.toContain(source)
      expect(unavailable).not.toContain('Público')
      expect(await context(first)).toContain('Público: Sul')
      await store.update(team, project._id, revoked!.revision, { memberIds: [duda] }, at)
      expect(await context(second)).toContain('Público: Sul')
      expect(await context(second)).not.toContain('R$ 300')

      await save(campaign([publicOf('Norte')]), as(duda))
      const latest = (await store.get(team, project._id))!

      expect(await context(first)).toContain('Público: Norte')
      await store.update(team, project._id, latest.revision, { memberIds: [] }, at)
      expect(await context(first)).not.toContain(source)
      expect(await context(first)).not.toContain('Público')
      expect(
        await agentMessages().findOne({ sessionId: second.sessionId, messageId: 'summary' }),
      ).toMatchObject({ parts: [summary] })
    } finally {
      await agentMessages().deleteOne({ sessionId: second.sessionId, messageId: 'summary' })
    }
  }, 60_000)

  test('a revision committed during a guidance read retires the decision excerpt already read', async () => {
    const project = await made()
    const bot = {
      ...taskFor(ana, project._id),
      avatar: '05-rembrandt',
      title: 'Project assistant',
      firstMessage: '',
      messageCount: 0,
      createdAt: at,
      lastActiveAt: at,
    }
    const save = async (proposal: DecisionProposal) => {
      const ready = preview(await prepareDecision(as(ana), project._id, proposal, enabled))

      return prepareDecision(as(ana), project._id, proposal, enabled, ready.receipt)
    }

    await agentConversations().insertOne(bot)
    await save(initial())
    const before = (await store.get(team, project._id))!
    const guidance = spyOn(
      getMemoryProvider('native')!.records!,
      'publishedGuidance',
    ).mockImplementationOnce(async () => {
      await save(campaign([publicOf('Sul'), { action: 'remove', key: 'budget' }]))

      return []
    })

    try {
      const during = await projectDecisionContext(team, ana, bot.sessionId)
      const after = (await store.get(team, project._id))!

      expect(guidance).toHaveBeenCalledTimes(1)
      expect(after.revision).toBe(before.revision)
      expect(after.decisionWriteSerial).toBe((before.decisionWriteSerial ?? 0) + 1)
      expect(during).toContain('treat the decision as unverified')
      expect(during).not.toContain('Público: Brasil')
      expect(during).not.toContain('R$ 300')
      const current = await projectDecisionContext(team, ana, bot.sessionId)

      expect(current).toContain('Público: Sul')
      expect(current).not.toContain('R$ 300')
    } finally {
      guidance.mockRestore()
    }
  }, 60_000)

  test('a decision outside the prompt budget remains current at its source', async () => {
    const project = await made()
    const bot = {
      ...taskFor(ana, project._id),
      avatar: '05-rembrandt',
      title: 'Project assistant',
      firstMessage: '',
      messageCount: 0,
      createdAt: at,
      lastActiveAt: at,
    }

    await agentConversations().insertOne(bot)
    const save = async (proposal: DecisionProposal) => {
      const ready = preview(await prepareDecision(as(ana), project._id, proposal, enabled))

      return prepareDecision(as(ana), project._id, proposal, enabled, ready.receipt)
    }
    const first = await save(initial())

    for (let index = 0; index < 12; index++) {
      await save({
        action: 'edit',
        subject: `Separate decision ${String(index)}`,
        reason: 'Reviewed',
        summary: 'Keep this supporting decision in the project. '.repeat(10),
        conditions: [],
      })
    }
    const current = await projectDecisionContext(team, ana, bot.sessionId)

    expect(current).toContain('Separate decision 11')
    expect(current).not.toContain(first.id!)
    expect(current).toContain('An omitted source is no evidence of withdrawal')
    expect((await decisionView(as(ana), project._id, first.id!)).current).toMatchObject({
      version: 1,
    })
  }, 60_000)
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
