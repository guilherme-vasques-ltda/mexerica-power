import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { entries } from '@/mexerica/notebooks/store'

import { prepareDecision } from '../decision-preview'
import { deliverableVersions } from '../deliverables/history'
import { createDeliverableRoutes } from '../deliverables/routes'
import { createDeliverable, updateDeliverable } from '../deliverables/service'
import { deliverables, mongoDeliverableStore } from '../deliverables/store'
import { changeNote, createNote } from '../notes'
import { mongoProjectStore, projects } from '../store'

import { readDeadlineCheck } from './service'
import { mongoDecisions } from './store'

import type { DecisionProposal } from '../decision'
import type { ProjectActor } from '../service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const colleague = new ObjectId().toHexString()
const actor = { teamId, userId, role: 'EDITOR' as const }
const now = () => new Date('2027-02-04T12:00:00Z')
const agreedAt = '2027-02-05T21:00:00.125Z'
const pageAt = '2027-02-05T17:00:00-03:00'
const emailAt = '2027-02-05T20:00:00-03:00'
const declaration = (value: string) => `Deadline: ${value}`
const confirmation = declaration(agreedAt)
const decisionDraft = (instant: string, decisionId?: string): DecisionProposal => ({
  action: 'edit',
  decisionId,
  subject: 'Holiday sales',
  reason: 'Set the promotion cutoff',
  conditions: [
    {
      action: 'set',
      condition: {
        key: 'deadline',
        kind: 'deadline',
        label: 'Prazo',
        value: { kind: 'instant', instant, timeZone: 'America/Sao_Paulo' },
      },
    },
  ],
})
const writes = () => true

async function preview(projectId: string, proposal: DecisionProposal) {
  const draft = await prepareDecision(actor, projectId, proposal, writes)

  if (draft.status !== 'preview') throw new Error('Expected a publication preview')

  return draft
}

async function confirm(projectId: string, proposal: DecisionProposal, receipt: string) {
  const result = await prepareDecision(actor, projectId, proposal, writes, receipt)

  if (result.status !== 'saved') throw new Error('Expected a published decision')

  return result
}
const deps = {
  now,
  decisions: mongoDecisions,
  projects: mongoProjectStore,
  store: mongoDeliverableStore,
}

function harness() {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  let viewer: ProjectActor = actor

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', viewer.teamId)
    c.set('userId', viewer.userId)
    c.set('teamRole', viewer.role)
    await next()
  })
  app.route('/', createDeliverableRoutes({ enabled: () => true, now }))

  return {
    as: (next: ProjectActor) => {
      viewer = next
    },
    read: (path: string) => app.request(path),
    patch: (path: string, data: object) =>
      app.request(path, {
        method: 'PATCH',
        body: JSON.stringify(data),
        headers: { 'content-type': 'application/json' },
      }),
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('approved draft checks in Mongo', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      ownerID: new ObjectId(userId),
      name: 'Draft agreement test',
      avatarUrl: '',
      contactEmails: [],
      createdAt: now(),
      updatedAt: now(),
      members: [userId, colleague].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR',
        joinedAt: now(),
      })),
    })
  })

  afterAll(async () => {
    await Promise.all([
      teams().deleteOne({ _id: new ObjectId(teamId) }),
      entries().deleteMany({ teamId }),
      deliverableVersions().deleteMany({ teamId }),
      deliverables().deleteMany({ teamId }),
      projects().deleteMany({ teamId }),
    ])
    await closeDb()
  })

  test('two disagreeing Agents converge on the approved time across draft revisions', async () => {
    const projectId = randomUUID()
    const h = harness()

    await deps.projects.insert({
      _id: projectId,
      teamId,
      createdBy: userId,
      name: 'Holiday sales',
      folder: projectId,
      repos: [],
      instructions: '',
      memberIds: [colleague],
      visibility: 'members',
      revision: 1,
      createdAt: now(),
      updatedAt: now(),
    })
    const legacy = await createNote(deps.projects, actor, projectId, {
      kind: 'decision',
      text: confirmation,
    })

    expect((await h.read(`/${projectId}/decisions/${legacy.id}/delivery-check`)).status).toBe(404)
    const initialProposal = decisionDraft(agreedAt)
    const initialPreview = await preview(projectId, initialProposal)
    const note = await confirm(projectId, initialProposal, initialPreview.receipt)

    expect(note.current.decision?.conditions[0]).toMatchObject({ label: 'Prazo' })
    const drafts = [
      { title: 'Website draft', initialTime: pageAt, botId: randomUUID(), sessionId: randomUUID() },
      { title: 'Email draft', initialTime: emailAt, botId: randomUUID(), sessionId: randomUUID() },
    ] as const
    const write = ({ title, initialTime, ...origin }: (typeof drafts)[number]) =>
      createDeliverable(
        deps,
        actor,
        projectId,
        {
          kind: 'file',
          title,
          content: `Draft approval needed\n\n${declaration(initialTime)}`,
          folder: '',
          status: 'todo',
        },
        origin,
      )
    const [page, email] = await Promise.all([write(drafts[0]), write(drafts[1])])

    expect(page.source).toMatchObject({ by: 'bot', botId: drafts[0].botId })
    expect(email.source).toMatchObject({ by: 'bot', botId: drafts[1].botId })
    const checkPath = `/${projectId}/decisions/${note.id}/delivery-check`
    const alerts = async () => {
      const response = await h.read('/deadline-alerts')

      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('private, no-store')

      return response.json() as Promise<{ items: unknown[] }>
    }
    const options = {
      expectedId: null,
      decisionVersion: note.current.version,
      deliverables: [
        { id: page.id, revision: page.revision },
        { id: email.id, revision: email.revision },
      ],
    }

    expect(await alerts()).toEqual({ items: [] })
    const racing = await Promise.all([h.patch(checkPath, options), h.patch(checkPath, options)])

    expect(racing.map((attempt) => attempt.status).toSorted((a, b) => a - b)).toEqual([204, 409])
    const check = (await (await h.read(checkPath)).json()) as { checkId: string }

    expect(check).toMatchObject({
      status: 'divergent',
      approvedBy: userId,
      approvedRevisions: [1, 1],
      expected: agreedAt,
      expectedTimeZone: 'America/Sao_Paulo',
      items: [
        { id: page.id, revision: 1, value: pageAt, status: 'divergent', line: 3 },
        { id: email.id, revision: 1, value: emailAt, status: 'divergent', line: 3 },
      ],
    })
    expect(await alerts()).toMatchObject({
      items: [
        {
          projectId,
          noteId: note.id,
          status: 'divergent',
          checkId: check.checkId,
          expectedTimeZone: 'America/Sao_Paulo',
        },
      ],
    })

    const correction = await updateDeliverable(
      deps,
      actor,
      projectId,
      page.id,
      { expectedRevision: 1, content: declaration('2027-02-06T00:00:00.125+03:00') },
      drafts[0],
    )

    expect(correction).toMatchObject({ revision: 2, source: { botId: drafts[0].botId } })
    expect(await alerts()).toMatchObject({
      items: [
        {
          items: [
            { id: page.id, revision: 2, status: 'verified' },
            { id: email.id, revision: 1, status: 'divergent' },
          ],
        },
      ],
    })
    expect((await h.patch(checkPath, { ...options, expectedId: check.checkId })).status).toBe(409)

    await updateDeliverable(
      deps,
      actor,
      projectId,
      email.id,
      { expectedRevision: 1, content: confirmation },
      drafts[1],
    )
    expect(await alerts()).toEqual({ items: [] })
    expect(await (await h.read(checkPath)).json()).toMatchObject({
      status: 'verified',
      approvedRevisions: [1, 1],
      items: [
        { id: page.id, revision: 2 },
        { id: email.id, revision: 2 },
      ],
    })

    const proposed = decisionDraft(emailAt, note.id)
    const edited = await preview(projectId, proposed)

    expect(await (await h.read(checkPath)).json()).toMatchObject({
      status: 'verified',
      expected: agreedAt,
    })
    expect(await alerts()).toEqual({ items: [] })
    const newDecision = await confirm(projectId, proposed, edited.receipt)

    expect(newDecision.current.version).toBe(note.current.version + 1)
    expect(await (await h.read(checkPath)).json()).toMatchObject({ status: 'changed' })
    expect(await alerts()).toEqual({ items: [] })
    expect(
      (
        await h.patch(checkPath, {
          expectedId: check.checkId,
          decisionVersion: note.current.version + 1,
          deliverables: [
            { id: page.id, revision: 2 },
            { id: email.id, revision: 2 },
          ],
        })
      ).status,
    ).toBe(204)
    expect(await alerts()).toMatchObject({ items: [{ expected: emailAt, status: 'divergent' }] })

    h.as({ ...actor, userId: colleague })
    expect((await h.read(checkPath)).status).toBe(200)
    expect(await alerts()).toEqual({ items: [] })
    const changed = await deps.projects.update(teamId, projectId, 1, { memberIds: [] }, now())

    expect(changed?.revision).toBe(2)
    const denied = await h.read(checkPath)

    expect(denied.status).toBe(404)
    expect(await denied.text()).not.toContain('Website draft')
    expect((await h.read(`/${projectId}/${page.id}`)).status).toBe(404)
    expect(await alerts()).toEqual({ items: [] })
    h.as(actor)
    expect(await alerts()).toMatchObject({ items: [{ status: 'divergent' }] })
    const ownerMember = { _id: new ObjectId(teamId), 'members.userId': new ObjectId(userId) }

    await teams().updateOne(ownerMember, { $set: { 'members.$.deletedAt': now() } })
    expect((await h.read(checkPath)).status).toBe(404)
    expect(await alerts()).toEqual({ items: [] })
    await teams().updateOne(ownerMember, { $unset: { 'members.$.deletedAt': '' } })
    const restore: DecisionProposal = {
      action: 'restore',
      decisionId: note.id,
      restoreVersion: note.current.version,
      subject: proposed.subject,
      reason: 'Restore the first sale cutoff',
    }
    const restored = await confirm(projectId, restore, (await preview(projectId, restore)).receipt)

    expect(await alerts()).toEqual({ items: [] })
    expect(await (await h.read(checkPath)).json()).toMatchObject({ status: 'changed' })
    await changeNote(deps.projects, actor, projectId, note.id, restored.current.version, 'forget')
    await expect(readDeadlineCheck(deps, actor, projectId, note.id)).rejects.toHaveProperty(
      'status',
      404,
    )
    expect(await alerts()).toEqual({ items: [] })
  })
})
