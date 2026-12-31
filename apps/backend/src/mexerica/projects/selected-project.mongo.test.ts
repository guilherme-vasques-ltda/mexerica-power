// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { entries } from '../notebooks/store'

import { projectDecisionContext } from './prompt'
import { createSelectedProject, selectedProjectSchema } from './selected-project'
import { mongoProjectStore, projects } from './store'

import type { ProjectActor } from './service'

const team = new ObjectId()
const owner = new ObjectId()
const other = new ObjectId()
const now = new Date('2026-10-01T00:00:00Z')
const actor: ProjectActor = {
  teamId: team.toHexString(),
  userId: owner.toHexString(),
  role: 'EDITOR',
}
const sessionId = randomUUID()
const deps = { store: mongoProjectStore, memberIds: async () => [], now: () => now }
const source = 'The first public demo will be on Friday.'
const ignored = 'Negotiation draft stays in this conversation.'
const draft = () => ({
  sessionId,
  attemptId: randomUUID(),
  name: 'Demo',
  objective: 'Prepare the reviewed demo.',
  selections: [{ messageId: 'demo', excerpt: source, decision: 'Prepare the demo for Monday.' }],
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('creating a private project from excerpts', () => {
  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: team,
      name: 'Fixture',
      ownerID: owner,
      members: [
        { userId: owner, role: 'EDITOR', createdAt: now },
        { userId: other, role: 'EDITOR', createdAt: now },
      ],
      createdAt: now,
      updatedAt: now,
    } as never)
    await agentConversations().insertOne({
      sessionId,
      teamId: actor.teamId,
      userId: actor.userId,
      title: 'Fixture',
      createdAt: now,
      lastActiveAt: now,
      firstMessage: '',
      messageCount: 1,
      generalAccess: 'none',
      metadata: { source: 'app' },
    } as never)
    await agentMessages().insertOne({
      sessionId,
      userId: actor.userId,
      messageId: 'demo',
      role: 'assistant',
      parts: [{ type: 'text', text: `${source} ${ignored}` }],
      updatedAt: now,
      createdAt: now,
    } as never)
  })

  afterAll(async () => {
    await entries().deleteMany({ teamId: actor.teamId })
    await projects().deleteMany({ teamId: actor.teamId })
    await agentConversations().deleteMany({ teamId: actor.teamId })
    await agentMessages().deleteMany({ sessionId })
    await teams().deleteOne({ _id: team })
    await closeDb()
  })

  test('one private project and one reviewed decision survive concurrent retries', async () => {
    const input = draft()
    const [created, repeated] = await Promise.all([
      createSelectedProject(deps, actor, input),
      createSelectedProject(deps, actor, input),
    ])

    expect(created).toMatchObject({
      _id: input.attemptId,
      visibility: 'private',
      memberIds: [],
      repos: [],
    })
    expect(repeated._id).toBe(created._id)
    expect(await projects().countDocuments({ teamId: actor.teamId })).toBe(1)
    const rows = await entries().find({ teamId: actor.teamId, projectId: created._id }).toArray()

    expect(rows).toHaveLength(1)
    expect(rows[0]?.text).toBe(input.selections[0]!.decision)
    expect(JSON.stringify(rows)).not.toContain(ignored)
    await agentConversations().insertOne({
      sessionId: 'fixture-project-agent',
      teamId: actor.teamId,
      userId: actor.userId,
      title: 'Fixture',
      avatar: 'fixture',
      generalAccess: 'none',
      mexericaProjectId: created._id,
      projectBotOf: created._id,
      createdAt: now,
      lastActiveAt: now,
      firstMessage: '',
      messageCount: 0,
    } as never)
    const context = await projectDecisionContext(
      actor.teamId,
      actor.userId,
      'fixture-project-agent',
    )

    expect(context).toContain(input.selections[0]!.decision)
    expect(context).not.toContain(source)
    expect(context).not.toContain(ignored)
    await expect(createSelectedProject(deps, actor, { ...input, name: 'Changed' })).rejects.toThrow(
      'already used',
    )
  })

  test('refuses someone else, altered excerpts, shared conversations and a reviewed credential', async () => {
    const attempts: [ProjectActor, ReturnType<typeof draft>][] = [
      [
        actor,
        { ...draft(), selections: [{ messageId: 'demo', excerpt: 'other', decision: 'Other' }] },
      ],
      [{ ...actor, userId: other.toHexString() }, draft()],
      [
        actor,
        { ...draft(), objective: '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----' },
      ],
    ]

    for (const [who, input] of attempts) {
      await expect(createSelectedProject(deps, who, input)).rejects.toThrow()
      expect(await projects().findOne({ _id: input.attemptId })).toBeNull()
    }
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'view' } })
    const shared = draft()

    await expect(createSelectedProject(deps, actor, shared)).rejects.toThrow(
      'Selection unavailable',
    )
    expect(await projects().findOne({ _id: shared.attemptId })).toBeNull()
    expect(selectedProjectSchema.safeParse({ ...draft(), visibility: 'team' }).success).toBe(false)
  })
})
