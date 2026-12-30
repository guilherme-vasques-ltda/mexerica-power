// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set. Ana's
// account is deleted; Bia, who shares the team and did the same things, keeps everything. The
// stores are played here: nothing reaches a bucket.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import * as skills from '@/lib/agent/skill-store/skills-s3'
import { closeDb, connectDb } from '@/lib/db'
import * as storage from '@/lib/storage'

import { FULL_ACCOUNT_DOMAINS } from './account-full'
import { NO_ONE, accountRecords } from './account-records'
import { DAY, NOW, ago, col, count, reset, seedTeam, seedUser } from './fixtures'
import { accountParent } from './parents'
import { ORIGIN_DOMAINS, eraseOriginData, planFor } from './run'
import { jobs } from './store'

const ALL = [...ORIGIN_DOMAINS, ...FULL_ACCOUNT_DOMAINS]
/** With what is still pending: the job is done only when nothing is. */
const erase = (now = NOW) => eraseOriginData(now, ALL)
const state = async (user: ObjectId) =>
  (await jobs().findOne({ identity: user.toHexString() }))?.state

const NAMES = [
  ...accountRecords.collections,
  'file_transfer_groups',
  'file_transfer_items',
  'skill_events',
  'skill_name_claims',
  'skill_origins',
  'skill_records',
]

async function did(user: ObjectId, team: ObjectId, tag: string) {
  const userId = user.toHexString()
  const teamId = team.toHexString()
  const personal = `teams/${teamId}/users/${userId}`
  const group = new ObjectId()
  const text = (what: string) => `${tag} ${what}`

  await col('agent_events').insertOne({ conversationId: 'c', event: text('event'), userId })
  await col('agent_task_reports').insertOne({
    _id: `report-${tag}` as never,
    userId,
    teamId,
    summary: text('report'),
  })
  await col('agent_todos').insertOne({ userId, teamId, taskId: 'c', title: text('todo') })
  await col('agent_team_memory_proposals').insertOne({
    userId,
    teamId,
    draftGene: { title: text('memory') },
  })
  for (const name of ['slack_agent_threads', 'lark_agent_threads', 'discord_agent_threads'])
    await col(name).insertOne({ agentUserId: userId, teamId, sessionId: tag, by: text('thread') })
  await col('discord_decisions').insertOne({
    _id: `decision-${tag}` as never,
    actorUserId: userId,
    teamId,
  })
  await col('agent_token_usage').insertMany([
    { recordId: text('alone'), userId, tokenCount: 1 },
    {
      recordId: `team-${tag}`,
      userId,
      actorUserId: userId,
      teamId,
      deviceId: tag,
      runtimeId: `local_${userId}_mac`,
      tokenCount: 2,
    },
  ])
  await col('database_query_audits').insertOne({
    teamId: team,
    userId,
    sessionId: tag,
    queryStatement: text('query'),
    queryInput: { filter: text('input') },
    operation: 'find',
  })
  await col('database_change_requests').insertMany(
    ['pending_approval', 'succeeded'].map((status) => ({
      teamId: team,
      requesterUserId: userId,
      title: text('title'),
      description: text('description'),
      risk: text('risk'),
      rollbackPlan: text('rollback'),
      status,
      authorizedExecutorUserIds: [userId, 'cleo'],
      approvals: [
        { userId, comment: text('approval') },
        { userId: 'cleo', comment: 'cleo agrees' },
      ],
      events: [
        { actorUserId: userId, comment: text('event comment') },
        { actorUserId: 'cleo', comment: 'cleo comment' },
      ],
      policySnapshot: { updatedBy: userId },
    })),
  )
  await col('plans').insertOne({
    teamId,
    createdBy: userId,
    title: 'The plan of the team',
    status: 'proposed',
    approvals: [{ userId }, { userId: 'cleo' }],
    actions: [
      {
        authorizedExecutorUserIds: [userId, 'cleo'],
        events: [{ actorUserId: userId, comment: text('plan comment') }],
      },
    ],
  })
  // Someone else's plan with no actions, which this person approved.
  await col('plans').insertOne({
    teamId,
    createdBy: 'cleo',
    approvedBy: userId,
    status: 'approved',
  })
  await col('permission_grant_proposals').insertOne({
    teamId,
    sessionId: 'c',
    createdByUserId: userId,
    decidedByUserId: userId,
    reason: text('reason'),
    status: 'proposed',
  })
  await col('file_transfer_groups').insertOne({ _id: group, teamId: team, userId })
  await col('file_transfer_items').insertOne({
    groupId: group,
    teamId: team,
    bucket: 'b',
    region: 'r',
    objectKey: `transfers/${tag}`,
  })
  await col('skill_records').insertMany([
    { scope: personal, name: text('own skill') },
    {
      scope: `teams/${teamId}`,
      name: `team-skill-${tag}`,
      createdByUserId: userId,
      updatedByUserId: 'cleo',
    },
  ])
  await col('skill_events').insertMany([
    { mutationId: text('own'), phase: 'result', scope: personal, actorUserId: userId },
    {
      mutationId: `team-${tag}`,
      phase: 'result',
      scope: `teams/${teamId}`,
      actorUserId: userId,
    },
  ])
  await col('skill_origins').insertOne({ _id: `${personal}/skills/x` as never, scope: personal })
  await col('skill_name_claims').insertOne({ _id: `${personal}/skills/x` as never })
}

const naming = async (id: string, tag: string) => {
  const rows = JSON.stringify(await Promise.all(NAMES.map((name) => col(name).find().toArray())))

  return { id: rows.includes(id), words: rows.includes(`${tag} `) }
}

async function kept(id: string) {
  const rows = await Promise.all(NAMES.map((name) => col(name).find().sort({ _id: 1 }).toArray()))

  return JSON.stringify(rows.map((each) => each.filter((row) => JSON.stringify(row).includes(id))))
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what a deleted account leaves in a team', () => {
  let files = new Set<string>()
  let sent = new Set<string>()
  let refuses = false
  let spies: { mockRestore: () => void }[] = []

  beforeAll(connectDb)
  afterAll(async () => {
    await reset()
    await closeDb()
  })
  beforeEach(async () => {
    await reset()
    for (const name of NAMES) await col(name).deleteMany({})
    refuses = false
    const gone = (from: Set<string>, key: string) => {
      if (refuses) throw new Error('store down')
      from.delete(key)
    }

    spies = [
      spyOn(skills, 'isSkillsS3Configured').mockReturnValue(true),
      spyOn(skills, 'getSkillsStore').mockReturnValue({
        listCommonPrefixes: () =>
          Promise.resolve([
            ...new Set([...files].map((key) => `${key.split('/').slice(0, 2).join('/')}/`)),
          ]),
        listUnderPrefix: (prefix: string) =>
          Promise.resolve(
            [...files].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
          ),
        deleteObject: async (key: string) => {
          gone(files, key)
        },
      } as never),
      spyOn(storage, 'getStorageProvider').mockReturnValue({
        deleteObject: async ({ key }: { key: string }) => {
          gone(sent, key)
        },
      } as never),
    ]
  })
  afterEach(() => {
    for (const spy of spies) spy.mockRestore()
  })

  async function world() {
    const ana = await seedUser(`ana-${new ObjectId().toHexString()}@x.test`)
    const bia = await seedUser(`bia-${new ObjectId().toHexString()}@x.test`)
    const team = await seedTeam(bia, undefined, [ana])
    const [a, b, teamId] = [ana, bia, team].map((id) => id.toHexString()) as [
      string,
      string,
      string,
    ]

    await did(ana, team, 'ana')
    await did(bia, team, 'bia')
    files = new Set(
      [`users/${a}/skills/x/SKILL.md`, `users/${b}/skills/x/SKILL.md`, 'skills/y/SKILL.md'].map(
        (key) => `teams/${teamId}/${key}`,
      ),
    )
    sent = new Set(['transfers/ana', 'transfers/bia'])
    await col('account_deletion_requests').insertOne({
      _id: a as never,
      email: 'x',
      requestedAt: ago(31),
      dueAt: ago(1),
      status: 'requested',
      updatedAt: ago(31),
    })

    return { ana, a, b, teamId }
  }

  test('her rows, her words and her id go, and the other person keeps everything', async () => {
    const w = await world()
    const before = await kept(w.b)

    await erase()
    expect(await naming(w.a, 'ana')).toEqual({ id: false, words: false })
    expect(await kept(w.b)).toBe(before)
    expect([...files]).toEqual([
      `teams/${w.teamId}/users/${w.b}/skills/x/SKILL.md`,
      `teams/${w.teamId}/skills/y/SKILL.md`,
    ])
    expect([...sent]).toEqual(['transfers/bia'])
  })

  test('nothing is pending any more, so the deletion ends with its receipt', async () => {
    const w = await world()

    expect(planFor('account', ALL).pending).toEqual([])
    await erase()
    expect(await state(w.ana)).toBe('done')
  })

  test('the team keeps what it cost, what ran and who else decided', async () => {
    const w = await world()

    await erase()
    expect(await col('agent_token_usage').findOne({ userId: NO_ONE })).toMatchObject({
      actorUserId: NO_ONE,
      teamId: w.teamId,
      tokenCount: 2,
    })
    expect(await col('database_query_audits').findOne({ userId: NO_ONE })).toMatchObject({
      operation: 'find',
      sessionId: null,
    })
    const requests = await col('database_change_requests')
      .find({ requesterUserId: NO_ONE })
      .sort({ status: 1 })
      .toArray()

    expect(requests.map(({ status }) => status)).toEqual(['canceled', 'succeeded'])
    for (const each of requests)
      expect(each).toMatchObject({
        authorizedExecutorUserIds: [NO_ONE, 'cleo'],
        approvals: [
          { userId: NO_ONE, comment: null },
          { userId: 'cleo', comment: 'cleo agrees' },
        ],
        events: [
          { actorUserId: NO_ONE, comment: null },
          { actorUserId: 'cleo', comment: 'cleo comment' },
        ],
      })
    expect(await col('plans').findOne({ createdBy: NO_ONE })).toMatchObject({
      status: 'cancelled',
      actions: [
        {
          authorizedExecutorUserIds: [NO_ONE, 'cleo'],
          events: [{ actorUserId: NO_ONE, comment: null }],
        },
      ],
    })
    expect(
      await count('plans', { createdBy: 'cleo', approvedBy: NO_ONE, status: 'approved' }),
    ).toBe(1)
    expect(await count('permission_grant_proposals', { status: 'rejected', reason: '' })).toBe(1)
    expect(await count('skill_records', { createdByUserId: null, updatedByUserId: 'cleo' })).toBe(1)
  })

  test('a store that refuses keeps the rows that lead to the files, for a later run', async () => {
    const w = await world()

    refuses = true
    await erase()
    expect(await state(w.ana)).toBe('external')
    expect(await count('file_transfer_items', { objectKey: 'transfers/ana' })).toBe(1)
    refuses = false
    await erase(new Date(NOW.getTime() + DAY))
    expect(await state(w.ana)).toBe('done')
    expect([...sent]).toEqual(['transfers/bia'])
  })

  test('a teammate goes on in her conversation while the job waits, and it still ends', async () => {
    const w = await world()

    await col('agent_conversations').insertOne({
      sessionId: 'shared',
      userId: w.a,
      teamId: w.teamId,
      kind: 'channel',
      generalAccess: 'none',
      participantIds: [w.b],
    })
    await col('agent_todos').insertOne({ userId: w.a, taskId: 'shared', title: 'asked by bia' })
    // Bia's own use of Ana's computer.
    await col('agent_token_usage').insertOne({
      recordId: 'bia-on-mac',
      userId: w.b,
      teamId: w.teamId,
      runtimeId: `local_${w.a}_mac`,
      deviceId: 'mac',
    })
    refuses = true
    await erase()
    expect(await state(w.ana)).toBe('external')
    await col('agent_token_usage').insertOne({
      recordId: 'late',
      userId: w.a,
      actorUserId: w.b,
      teamId: w.teamId,
    })
    const group = new ObjectId()

    await col('file_transfer_groups').insertOne({ _id: group, userId: w.a })
    await col('file_transfer_items').insertOne({
      groupId: group,
      bucket: 'b',
      region: 'r',
      objectKey: 'transfers/late',
    })
    sent.add('transfers/late')
    refuses = false
    await erase(new Date(NOW.getTime() + DAY))
    expect(await state(w.ana)).toBe('done')
    expect((await naming(w.a, 'ana')).id).toBe(false)
    expect([...sent]).toEqual(['transfers/bia'])
    expect(await count('agent_todos', { title: 'asked by bia', userId: NO_ONE })).toBe(1)
    expect(await count('agent_token_usage', { recordId: 'late', actorUserId: w.b })).toBe(1)
    const used = await col('agent_token_usage').findOne({ recordId: 'bia-on-mac' })

    expect(used).toMatchObject({ userId: w.b })
    expect(used).not.toHaveProperty('runtimeId')
    await col('agent_conversations').deleteMany({ sessionId: 'shared' })
  })

  test('a row that arrives as the account itself goes is found again, and it still ends', async () => {
    const w = await world()
    const real = accountParent.erase
    const parent = spyOn(accountParent, 'erase').mockImplementation(async (...args) => {
      await col('agent_token_usage').insertOne({
        recordId: `late-${String(parent.mock.calls.length)}`,
        userId: w.a,
        teamId: w.teamId,
      })
      await real(...args)
    })

    try {
      await erase()
    } finally {
      parent.mockRestore()
    }
    await erase(new Date(NOW.getTime() + DAY))
    expect(await state(w.ana)).toBe('done')
    expect(await count('agent_token_usage', { userId: w.a })).toBe(0)
    expect(await count('agent_token_usage', { recordId: /^late-/ })).toBeGreaterThan(0)
    // The whole deletion runs more than once here.
  }, 20_000)
})
