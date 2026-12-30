// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set. Ana's
// account is deleted; Bia, who shares a team and looks just like her, keeps everything. The
// services are played by a local fetch: nothing here reaches them.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { GridFSBucket, ObjectId } from 'mongodb'

import { config } from '@/config'
import { fetchDirectoryUsers } from '@/lib/agent/directory'
import { closeDb, connectDb, db } from '@/lib/db'
import { endAccountUse } from '@/lib/identity/account-deletion'
import { deleteComposioAccount } from '@/lib/personal-credentials/composio'
import { seal } from '@/lib/personal-credentials/seal'

import { departureRevoker, revocations } from '../../composio-revocation-queue'

import { FULL_ACCOUNT_DOMAINS } from './account-full'
import { DAY, NOW, ago, col, count, reset, seedTeam, seedUser } from './fixtures'
import {
  ORIGIN_DOMAINS,
  countFullAccounts,
  eraseOriginData,
  logFullAccounts,
  originErasurePass,
  planFor,
} from './run'
import { jobs } from './store'

import type { Domain } from './types'

const realFetch = globalThis.fetch
const realGithub = { ...config.byos.github }
const sealKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const githubKey = process.env.GITHUB_TOKEN_ENCRYPTION_KEY
const none = () => []
const later = (days: number) => new Date(NOW.getTime() + days * DAY)
const erase = (now = NOW) =>
  eraseOriginData(now, [...ORIGIN_DOMAINS, ...FULL_ACCOUNT_DOMAINS], none)
const job = (user: ObjectId) => jobs().findOne({ identity: user.toHexString() })
let calls: string[] = []
let github = 204

const TOUCHED = [
  'agent_devices',
  'agent_devices_forgotten',
  'agent_device_access_audit',
  'agent_device_exec_audit',
  'agent_device_join_tokens',
  'agent_device_runtime_sessions',
  'agent_device_share_trusts',
  'agent_runtime_metric_samples',
  'agent_triggers',
  'agent_trigger_history',
  'agent_reminders',
  'agent_bot_imports',
  'agent_bot_import_files.files',
  'agent_bot_import_files.chunks',
  'cost_dashboards',
  'cost_panels',
  'cost_panel_snapshots',
  'database_connections',
  'lark_user_mappings',
  'personal_credentials',
  'personal_credential_oauth_pending',
  'plans',
  'runtime_login_attempts',
  'slack_user_mappings',
  'team_byos_bindings',
  'whatsapp_agents',
]

async function belongings(user: ObjectId, team: ObjectId, tag: string) {
  const userId = user.toHexString()
  const teamId = team.toHexString()
  const deviceId = `mac-${tag}`
  const dashboard = new ObjectId()
  const fileId = new ObjectId()

  await col('agent_devices').insertOne({
    userId,
    deviceId,
    label: `${tag} laptop`,
    lastSeen: { ip: `ip-${tag}`, country: 'BR' },
    credentialHash: `hash-${tag}`,
    access: [{ teamId, everyone: true, userIds: [], managerIds: [] }],
  })
  await col('agent_devices_forgotten').insertOne({ userId, deviceId: `old-${tag}`, signIns: [] })
  await col('agent_device_exec_audit').insertOne({
    ownerUserId: userId,
    deviceId,
    actorUserId: userId,
    command: `echo ${tag}`,
    requestedAt: NOW,
  })
  await col('agent_device_access_audit').insertOne({
    ownerUserId: userId,
    deviceId,
    actorUserId: userId,
    changedAt: NOW,
  })
  await col('agent_device_join_tokens').insertOne({ _id: `join-${tag}` as never, userId })
  await col('agent_device_runtime_sessions').insertOne({
    ownerUserId: userId,
    deviceId,
    sessionId: tag,
  })
  await col('agent_device_share_trusts').insertOne({
    ownerId: userId,
    deviceId,
    teamId,
    actorId: 'x',
  })
  await col('agent_runtime_metric_samples').insertOne({ runtimeId: `local_${userId}_${deviceId}` })
  await col('runtime_login_attempts').insertOne({ _id: `login-${tag}` as never, userId, teamId })
  await col('agent_triggers').insertOne({
    _id: new ObjectId(),
    userId,
    teamId,
    triggerType: 'webhook',
    targetSessionId: `shared-${tag}`,
    prompt: `${tag} routine`,
  })
  await col('agent_reminders').insertOne({
    userId,
    sessionId: `shared-${tag}`,
    text: `${tag} reminder`,
  })
  await col('plans').insertMany([
    { createdBy: userId, title: `${tag} own plan` },
    { createdBy: userId, teamId, title: `${tag} team plan` },
  ])
  await col('slack_user_mappings').insertOne({ nuphosUserId: userId, slackUserId: tag, teamId })
  await col('lark_user_mappings').insertOne({ nuphosUserId: userId, larkOpenId: tag, teamId })
  await col('whatsapp_agents').insertOne({ userId, teamId, sessionId: tag })
  await col('cost_dashboards').insertMany([
    { _id: dashboard, teamId: team, createdBy: userId, visibility: 'personal' },
    { _id: new ObjectId(), teamId: team, createdBy: userId, name: `${tag} for the team` },
  ])
  await col('cost_panels').insertOne({ _id: new ObjectId(), dashboardId: dashboard })
  await col('cost_panel_snapshots').insertOne({ dashboardId: dashboard })
  const upload = new GridFSBucket(db(), {
    bucketName: 'agent_bot_import_files',
  }).openUploadStreamWithId(fileId, tag)

  await new Promise<void>((resolve, reject) => {
    upload.on('finish', () => {
      resolve()
    })
    upload.on('error', reject)
    upload.end(Buffer.from(`${tag} import`))
  })
  await col('agent_bot_imports').insertOne({
    _id: `import-${tag}` as never,
    userId,
    teamId,
    fileId,
  })
  await col('personal_credentials').insertOne({
    userId,
    provider: 'github',
    providerUserId: tag,
    login: tag,
    encryptedAccessToken: seal('github', `github of ${tag}`),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  })
}

async function world() {
  const ana = await seedUser(`ana-${new ObjectId().toHexString()}@x.test`)
  const bia = await seedUser(`bia-${new ObjectId().toHexString()}@x.test`)
  const team = await seedTeam(bia, undefined, [ana])
  const [a, b, teamId] = [ana, bia, team].map((id) => id.toHexString()) as [string, string, string]

  await belongings(ana, team, 'ana')
  await belongings(bia, team, 'bia')
  // Bia's second computer, which Ana could use and signed an agent in on.
  await col('agent_devices').insertOne({
    userId: b,
    deviceId: 'shared',
    access: [{ teamId, everyone: false, userIds: [a, 'cleo'], managerIds: [a] }],
    signIns: [
      { agent: 'codex', userId: a, teamId, at: ago(5) },
      { agent: 'claude-code', userId: b, teamId, at: ago(5) },
    ],
  })
  // The team's cloud computer: Ana made it, so its address keeps her id after it passes on.
  await col('agent_devices').insertOne({
    userId: a,
    deviceId: 'cloud',
    box: { provider: 'instabox', teamId, createdBy: a, sandboxId: 's' },
    access: [{ teamId, everyone: true, userIds: [], managerIds: [] }],
  })
  await col('agent_device_exec_audit').insertMany([
    {
      ownerUserId: a,
      deviceId: 'cloud',
      actorUserId: b,
      command: 'bia on cloud',
      requestedAt: NOW,
    },
    {
      ownerUserId: b,
      deviceId: 'shared',
      actorUserId: a,
      command: 'ana on shared',
      requestedAt: NOW,
    },
  ])
  await col('agent_device_exec_audit').insertOne({
    ownerUserId: b,
    deviceId: 'shared',
    actorUserId: b,
    conversationOwnerUserId: a,
    command: 'bia for ana',
    requestedAt: NOW,
  })
  await col('agent_device_access_audit').insertOne({
    ownerUserId: b,
    deviceId: 'shared',
    actorUserId: a,
    via: 'share',
    changedAt: NOW,
  })
  await col('database_connections').insertMany([
    { name: 'both', teamId: team, access: { memberAllowList: [a, b], ownerUserId: b } },
    { name: 'hers', teamId: team, access: { memberAllowList: [a], ownerUserId: a } },
    { name: 'open', teamId: team, access: { memberAllowList: ['*'] } },
  ])
  await col('team_byos_bindings').insertOne({
    _id: team,
    sentryAccounts: [
      { id: new ObjectId(), name: 'both', access: { memberAllowList: [a, b], ownerUserId: b } },
      { id: new ObjectId(), name: 'hers', access: { memberAllowList: [a], ownerUserId: a } },
      { id: new ObjectId(), name: 'plain' },
    ],
  })
  await col('account_deletion_requests').insertOne({
    _id: a as never,
    email: 'x',
    requestedAt: ago(31),
    dueAt: ago(1),
    status: 'requested',
    updatedAt: ago(31),
  })

  return { ana, bia, a, b, team, teamId }
}

/** Every row that is only Bia's, as stored: equal before and after. */
async function bias(b: string) {
  const rows: Record<string, unknown> = {}

  for (const name of TOUCHED)
    rows[name] = await col(name)
      .find({
        deviceId: { $ne: 'shared' },
        $or: ['userId', 'ownerUserId', 'ownerId', 'createdBy', 'nuphosUserId'].map((field) => ({
          [field]: b,
        })),
      })
      .sort({ _id: 1 })
      .toArray()

  return JSON.stringify(rows)
}

const dump = async () =>
  JSON.stringify(await Promise.all(TOUCHED.map((name) => col(name).find().toArray())))

async function expectAnaGone(w: Awaited<ReturnType<typeof world>>) {
  const own = { userId: w.a, box: { $exists: false } }

  expect(await count('agent_devices', own)).toBe(0)
  const all = await dump()

  for (const text of [
    'ana laptop',
    'ip-ana',
    'echo ana',
    'ana routine',
    'ana reminder',
    'ana own plan',
    'old-ana',
    'login-ana',
    'join-ana',
    'import-ana',
  ])
    expect([text, all.includes(text)]).toEqual([text, false])
  for (const name of ['personal_credentials', 'whatsapp_agents', 'agent_triggers'])
    expect([name, await count(name, { userId: w.a })]).toEqual([name, 0])
  for (const name of ['slack_user_mappings', 'lark_user_mappings'])
    expect([name, await count(name, { nuphosUserId: w.a })]).toEqual([name, 0])
  expect(await count('cost_dashboards', { createdBy: w.a, visibility: 'personal' })).toBe(0)
  expect(await count('cost_panels')).toBe(1)
  expect(await count('agent_bot_import_files.files')).toBe(1)
  expect(await count('agent_bot_import_files.chunks')).toBe(1)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('all a deleted account keeps', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await reset()
    await closeDb()
  })
  beforeEach(async () => {
    await reset()
    for (const name of TOUCHED) await col(name).deleteMany({})
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
    process.env.GITHUB_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString('base64')
    Object.assign(config.byos.github, { clientId: 'id', clientSecret: 'invented' })
    calls = []
    github = 204
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      calls.push(`${String(url)} ${init?.body as string}`)

      return new Response(null, { status: github })
    }) as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = realFetch
    Object.assign(config.byos.github, realGithub)
    for (const [name, value] of [
      ['LINEAR_TOKEN_ENCRYPTION_KEY', sealKey],
      ['GITHUB_TOKEN_ENCRYPTION_KEY', githubKey],
    ] as const)
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
  })

  test('takes the computers, credentials and personal rows, and nothing of the other person', async () => {
    const w = await world()
    const before = await bias(w.b)

    await erase()
    expect((await job(w.ana))?.hold?.detail).toBeUndefined()
    expect((await job(w.ana))?.state).toBe('done')
    await expectAnaGone(w)
    expect(await bias(w.b)).toBe(before)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('github of ana')
  })

  test('leaves the team its computers and connections, without the person', async () => {
    const w = await world()

    await erase()
    const shared = await col('agent_devices').findOne({ deviceId: 'shared' })

    expect(shared?.access).toEqual([
      { teamId: w.teamId, everyone: false, userIds: ['cleo'], managerIds: [] },
    ])
    expect(
      (shared?.signIns as { agent: string; endedAt?: Date }[]).find(
        (each) => each.agent === 'codex',
      )?.endedAt,
    ).toBeInstanceOf(Date)
    expect(await col('agent_devices').findOne({ deviceId: 'cloud' })).toMatchObject({
      userId: w.a,
      box: { createdBy: w.b },
    })
    // What anyone did on someone else's computer is that owner's history, and stays.
    for (const command of ['bia on cloud', 'ana on shared', 'bia for ana'])
      expect([command, await count('agent_device_exec_audit', { command })]).toEqual([command, 1])
    expect(await count('agent_device_access_audit', { deviceId: 'shared', via: 'share' })).toBe(1)
    // The finished deletion leaves no account to name; the history route then says removed.
    expect(await fetchDirectoryUsers([w.a])).toEqual({})
    const lists = Object.fromEntries(
      (await col('database_connections').find().toArray()).map((row) => [row.name, row.access]),
    )

    expect(lists).toEqual({
      both: { memberAllowList: [w.b], ownerUserId: w.b },
      hers: { memberAllowList: [] },
      open: { memberAllowList: ['*'] },
    })
    const team = await col('team_byos_bindings').findOne({ _id: w.team })

    expect(
      (team?.sentryAccounts as { name: string; access?: { memberAllowList: string[] } }[]).map(
        ({ name, access }) => [name, access?.memberAllowList],
      ),
    ).toEqual([
      ['both', [w.b]],
      ['plain', undefined],
    ])
    expect(await count('plans', { title: 'ana team plan' })).toBe(1)
    expect(await count('cost_dashboards', { name: 'ana for the team' })).toBe(1)
  })

  test('waits while the service refuses, keeps the key, and ends it on a later run', async () => {
    const w = await world()

    github = 503
    await erase()
    expect(await job(w.ana)).toMatchObject({
      state: 'external',
      hold: { reason: 'waiting_provider', detail: 'account-credentials:credentials' },
    })
    expect(await count('personal_credentials', { userId: w.a })).toBe(1)
    expect(await count('agent_devices', { userId: w.a, deviceId: 'mac-ana' })).toBe(1)
    github = 404
    await erase(later(1))
    expect((await job(w.ana))?.state).toBe('done')
    await expectAnaGone(w)
  })

  test('asking to delete takes a sign-in out of use, and one GitHub did not end is ended later', async () => {
    const was = config.mexericaAccountErasure
    const held = { userId: { $regex: '^ended:' } }

    config.mexericaAccountErasure = { mode: 'erase' }
    try {
      const w = await world()

      github = 503
      await endAccountUse(w.a)
      expect(await count('personal_credentials', { userId: w.a })).toBe(0)
      expect(await count('personal_credentials', held)).toBe(1)
      await erase()
      expect((await job(w.ana))?.state).toBe('external')
      expect(await count('personal_credentials', held)).toBe(1)
      github = 204
      await erase(later(1))
      expect((await job(w.ana))?.state).toBe('done')
      expect(await count('personal_credentials', held)).toBe(0)
      expect(calls.every((call) => call.includes('github of ana'))).toBe(true)
      await endAccountUse(w.b)
      expect(await count('personal_credentials')).toBe(0)
    } finally {
      config.mexericaAccountErasure = was
    }
  })

  test('the hourly pass ends a sign-in set aside, even with the eraser off by then', async () => {
    const was = config.mexericaAccountErasure

    try {
      const w = await world()

      github = 503
      config.mexericaAccountErasure = { mode: 'erase' }
      await endAccountUse(w.a)
      config.mexericaAccountErasure = { mode: 'off' }
      github = 204
      await originErasurePass(NOW)
      expect(await count('personal_credentials')).toBe(1)
      expect(await count('personal_credentials', { userId: w.b })).toBe(1)
    } finally {
      config.mexericaAccountErasure = was
    }
  })

  test('a Gmail or Outlook connection the provider did not end is queued to end later', async () => {
    const w = await world()
    const key = config.byos.composio.apiKey

    config.byos.composio.apiKey = 'invented'
    try {
      for (const provider of ['gmail', 'outlook'])
        await col('personal_credentials').insertOne({
          userId: w.a,
          teamId: w.teamId,
          provider,
          providerUserId: provider,
          login: provider,
          composioAccountId: `${provider}-of-ana`,
          encryptedRefreshToken: null,
          accessTokenExpiresAt: null,
          createdAt: NOW,
          updatedAt: NOW,
        })
      github = 503
      await endAccountUse(w.a)
      expect(await count('personal_credentials', { userId: w.a })).toBe(0)
      const queued = await revocations().find({ userId: w.a }).sort({ _id: 1 }).toArray()

      expect(queued.map(({ _id, teamId }) => [_id, teamId])).toEqual([
        ['gmail-of-ana', w.teamId],
        ['outlook-of-ana', w.teamId],
      ])
      github = 204
      await departureRevoker(deleteComposioAccount).processRevocations()
      expect(await revocations().countDocuments({ userId: w.a })).toBe(0)
    } finally {
      config.byos.composio.apiKey = key
      await revocations().deleteMany({ userId: w.a })
    }
  })

  test('with the eraser off, asking to delete keeps no sign-in behind', async () => {
    const w = await world()

    github = 503
    await endAccountUse(w.a)
    expect(await count('personal_credentials')).toBe(1)
    expect(await count('personal_credentials', { userId: w.b })).toBe(1)
  })

  test('a cloud computer of a team she still owns waits for that team, and no run goes round', async () => {
    const w = await world()
    const own = await seedTeam(w.ana)

    // Bia made it and left; it passed to Ana, as it does before she may delete her account.
    await col('agent_devices').insertOne({
      userId: w.b,
      deviceId: 'left-behind',
      box: { provider: 'instabox', teamId: own.toHexString(), createdBy: w.a, sandboxId: 's' },
    })
    await erase()
    expect(await job(w.ana)).toMatchObject({
      state: 'children',
      hold: { reason: 'waiting_children' },
    })
  })

  test('her name leaves a computer granted in a team deleted long ago', async () => {
    const w = await world()
    const gone = (await seedTeam(w.bia, ago(3))).toHexString()

    await col('agent_devices').updateOne({ deviceId: 'mac-bia' }, {
      $push: {
        access: { teamId: gone, everyone: false, userIds: [w.a, 'cleo'], managerIds: [w.a] },
      },
    } as never)
    await erase()
    expect((await job(w.ana))?.state).toBe('done')
    const mac = await col('agent_devices').findOne({ deviceId: 'mac-bia' })

    expect((mac?.access as unknown[]).at(-1)).toEqual({
      teamId: gone,
      everyone: false,
      userIds: ['cleo'],
      managerIds: [],
    })
  })

  test('data found again and again waits for a later run instead of holding this one', async () => {
    const w = await world()
    let found = 0
    const restless: Domain = {
      name: 'restless',
      kind: 'account',
      collections: [],
      discover: () => {
        found++

        return Promise.resolve({ counts: {} })
      },
      erase: () => Promise.resolve(),
      residue: () => Promise.resolve({}),
      stale: () => Promise.resolve(true),
    }

    await eraseOriginData(NOW, [...ORIGIN_DOMAINS, restless], none)
    expect(await job(w.ana)).toMatchObject({ hold: { reason: 'retry', detail: 'found_again' } })
    expect(found).toBeLessThan(10)
  })

  test('a count that fails keeps nothing else from running', async () => {
    const was = config.mexericaAccountErasure

    config.mexericaAccountErasure = { mode: 'count' }
    try {
      await logFullAccounts(NOW, () => Promise.reject(new Error('count down')))
      const team = await seedTeam(await seedUser('gone@x.test'), ago(40))

      await originErasurePass(NOW)
      expect(await jobs().countDocuments({ identity: team.toHexString() })).toBe(1)
    } finally {
      config.mexericaAccountErasure = was
    }
  })

  test('counting writes nothing', async () => {
    await world()
    const before = await dump()
    const [report] = await countFullAccounts(NOW)

    expect(report?.counts).toMatchObject({
      'account-computers': { agent_devices: 1, agent_devices_forgotten: 1 },
      'account-credentials': { personal_credentials: 1 },
      'account-rows': { agent_triggers: 1, agent_reminders: 1, plans: 1 },
    })
    expect(await dump()).toBe(before)
    expect(calls).toEqual([])
  })

  test('still waits only for what no eraser takes in full', () => {
    const before = planFor('account', ORIGIN_DOMAINS).pending
    const after = planFor('account', [...ORIGIN_DOMAINS, ...FULL_ACCOUNT_DOMAINS]).pending

    for (const name of ['agent_devices', 'personal_credentials']) {
      expect(before).toContain(name)
      expect(after).not.toContain(name)
    }
    for (const name of [
      'agent_conversations',
      'skill_records',
      'file_transfer_groups',
      'agent_token_usage',
    ])
      expect(after).toContain(name)
  })
})
