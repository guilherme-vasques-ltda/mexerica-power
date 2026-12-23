// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { readFileSync } from 'node:fs'

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createTeamForUser } from '@/lib/identity'
import { teams, users } from '@/lib/identity/shared'
import { deleteTeam } from '@/lib/identity/team-removal'
import { exportTeam } from '@/lib/team-migration/export'
import { importTeam } from '@/lib/team-migration/import'
import { validateTeamArchive } from '@/lib/team-migration/validate'

import { composioRevoker } from '../composio-connection-revoke'
import { createComposioConnectionRoutes } from '../composio-connection-routes'
import { composioNameSource } from '../composio-name-source'
import { departureRevoker } from '../composio-revocation-queue'
import { connectionNames } from '../connection-names'
import { onlyLiveSkillNotices } from '../live-teams'
import { defaultWatchDeps } from '../skill-packs/watch'

import { TEAM_RETENTION_MS, eraseDueMexericaData } from './erasure'
import { MEXERICA_TEAM_DATA, signInErasers } from './registry'

import type { Exclusion } from '@/lib/team-migration/report'
import type { TeamAuthVariables } from '@/middleware/auth'

// One pass runs every eraser and sweep in turn, hundreds of round trips to the database.
setDefaultTimeout(30_000)

const DAY = 24 * 60 * 60 * 1000
const revoked: string[] = []
let whileRevoking: (() => Promise<unknown>) | undefined
const revoker = composioRevoker(
  async (accountId) => {
    revoked.push(accountId)
    await whileRevoking?.()
  },
  () => Promise.reject(new Error('no Composio in tests')),
)
// The real erasers, with the sign-in revocation pointed at a fake Composio.
const fakeSignIns = signInErasers(revoker.removeTeam, revoker.removeAll)
// The departure queue, worked by the real revoker against the same fake Composio before each check.
const { processRevocations } = departureRevoker(async (accountId) => {
  revoked.push(accountId)
  await whileRevoking?.()
})
const afterQueue = (erase?: (id: string) => Promise<unknown>) => async (id: string) => {
  await processRevocations(undefined, 1000)
  await erase?.(id)
}
const entries = MEXERICA_TEAM_DATA.map((entry) =>
  entry.collection.startsWith('mexerica_composio_connection')
    ? { ...entry, ...fakeSignIns }
    : entry.collection === 'mexerica_composio_revocations'
      ? {
          ...entry,
          eraseTeam: afterQueue(entry.eraseTeam),
          eraseAccount: afterQueue(entry.eraseAccount),
        }
      : entry,
)
const savedDb = config.mongoDb
const testDb = `mexerica_team_data_${new ObjectId().toHexString()}`

const named = (name: string) => db().collection<{ _id: string } & Record<string, unknown>>(name)
const count = (name: string, filter: Record<string, unknown>) =>
  db().collection(name).countDocuments(filter)

async function seed(team: string, owner: string, secret: string) {
  const at = new Date()

  await db()
    .collection('mexerica_composio_connections')
    .insertOne({
      teamId: team,
      userId: owner,
      space: 'personal',
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `cu-${secret}`,
      composioAccountId: `acct-${secret}`,
      authConfigId: 'ac',
      identity: 'person@example.com',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    })
  await db()
    .collection('mexerica_connection_policies')
    .insertOne({
      teamId: team,
      botId: 'bot',
      connection: 'composio:x',
      mode: 'selected',
      effects: ['read'],
      revision: 1,
      updatedBy: owner,
      updatedAt: at,
    })
  await named('mexerica_connection_names').insertMany([
    { _id: `team:${team}:shared:notion`, revision: 1, nextNumber: 2, entries: [] },
    { _id: `mcp:${team}`, revision: 1, nextNumber: 2, entries: [] },
    { _id: `personal:${owner}:notion`, revision: 1, nextNumber: 2, entries: [] },
  ])
  await named('mexerica_gmail_policy_migrations').insertOne({ _id: `${team}:bot`, at })
  await db().collection('mexerica_ai_gateway_usage').insertOne({
    userId: owner,
    teamId: team,
    plan: 'free',
    route: 'chat',
    status: 200,
    createdAt: at,
  })
  await db().collection('mexerica_composio_action_log').insertOne({
    teamId: team,
    ownerUserId: owner,
    botId: 'bot',
    toolkit: 'notion',
    action: 'read',
    outcome: 'succeeded',
    at,
  })
  await db()
    .collection('mexerica_voice_keys')
    .insertOne({
      userId: new ObjectId(owner),
      provider: 'openai',
      secret: `voice-${secret}`,
      revision: 1,
      last4: '1234',
      status: 'ok',
      updatedAt: at,
      createdAt: at,
    })
  await named('mexerica_gmail_account_owners').insertOne({ _id: owner, revision: 1 })
  await named('mexerica_composio_members').insertOne({ _id: owner, revision: 1 })
}

const teamRows = (team: string) =>
  Promise.all([
    count('mexerica_composio_connections', { teamId: team }),
    count('mexerica_connection_policies', { teamId: team }),
    count('mexerica_connection_names', {
      _id: { $in: [`team:${team}:shared:notion`, `mcp:${team}`] },
    }),
    count('mexerica_gmail_policy_migrations', { _id: `${team}:bot` }),
    count('mexerica_ai_gateway_usage', { teamId: team }),
    count('mexerica_composio_action_log', { teamId: team }),
  ])

const accountRows = (owner: string) =>
  Promise.all([
    count('mexerica_composio_connections', { userId: owner }),
    count('mexerica_connection_names', { _id: `personal:${owner}:notion` }),
    count('mexerica_ai_gateway_usage', { userId: owner }),
    count('mexerica_composio_action_log', { ownerUserId: owner }),
    count('mexerica_voice_keys', { userId: new ObjectId(owner) }),
    count('mexerica_gmail_account_owners', { _id: owner }),
    count('mexerica_composio_members', { _id: owner }),
  ])

async function person() {
  const _id = new ObjectId()

  await users().insertOne({
    _id,
    email: `${_id.toHexString()}@example.com`,
    name: 'Person',
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)

  return _id.toHexString()
}

async function ownedTeam() {
  const owner = await person()
  const teamId = (await createTeamForUser(owner, 'Source')).id

  await seed(teamId, owner, `SECRET-${teamId}`)

  return { owner, teamId }
}

const receipt = (key: string) =>
  db()
    .collection<{ _id: string; erasedAt?: Date; nextAttemptAt?: Date }>('mexerica_data_erasures')
    .findOne({ _id: key })

/** Rows of the newer areas, for a team and its owner and for another team and its own. */
async function newerRows() {
  const { owner, teamId } = await ownedTeam()
  const other = await ownedTeam()
  const bot = `bot${new ObjectId().toHexString()}`
  const otherBot = `bot${new ObjectId().toHexString()}`
  const ours = `teams/${teamId}`
  const theirs = `teams/${other.teamId}`
  const raw = (name: string) => db().collection(name)

  await raw('agent_conversations').insertMany([
    { sessionId: bot, teamId, userId: owner },
    { sessionId: otherBot, teamId: other.teamId, userId: other.owner },
  ])
  await named('mexerica_whatsapp_numbers').insertMany([
    { _id: bot, teamId, ownerId: owner, state: 'connected', generation: 1 },
    {
      _id: otherBot,
      teamId: other.teamId,
      ownerId: other.owner,
      state: 'connected',
      generation: 0,
    },
  ])
  for (const botId of [bot, otherBot]) {
    const inboxId = new ObjectId()

    await raw('mexerica_whatsapp_inboxes').insertOne({ _id: inboxId, botId, generation: 0 })
    await raw('mexerica_whatsapp_contacts').insertOne({ inboxId, botId, key: 'k' })
    await raw('mexerica_whatsapp_messages').insertOne({ inboxId, botId, waId: 'w' })
  }
  await named('mexerica_chat_setting_proposals').insertMany([
    { _id: `${teamId}-p`, teamId, forUserId: owner },
    { _id: `${other.teamId}-p`, teamId: other.teamId, forUserId: other.owner, decidedBy: owner },
  ])
  await named('mexerica_skill_pack_installs').insertMany([
    { _id: `${ours}|a` },
    { _id: `${ours}/users/${owner}|b` },
    { _id: `${theirs}|a` },
    { _id: `${theirs}/users/${owner}|c` },
    { _id: `${theirs}/users/${other.owner}|d` },
  ])
  await named('mexerica_skill_pack_updates').insertMany([
    { _id: `${ours}|p`, teamId, userIds: [owner], seenBy: [] },
    {
      _id: `${theirs}|p`,
      teamId: other.teamId,
      userIds: [owner, other.owner],
      seenBy: [owner],
    },
  ])
  await named('mexerica_storage_spaces').insertOne({ _id: `${teamId}-s`, teamId })
  await named('mexerica_storage_files').insertOne({ _id: `${teamId}-f`, teamId })
  await named('mexerica_storage_connections').insertMany([
    { _id: `${teamId}-c`, teamId, userId: other.owner },
    { _id: `${other.teamId}-c`, teamId: other.teamId, userId: other.owner },
  ])
  await named('mexerica_storage_connection_heads').insertMany([
    { _id: `${teamId}:${other.owner}`, teamId, userId: other.owner, connectionId: `${teamId}-c` },
    {
      _id: `${other.teamId}:${other.owner}`,
      teamId: other.teamId,
      userId: other.owner,
      connectionId: `${other.teamId}-c`,
    },
  ])
  await named('mexerica_transcription_usage').insertMany([
    { _id: `${owner}:2026-12`, userId: owner },
    { _id: `${other.owner}:2026-12`, userId: other.owner },
  ])
  for (const botId of [bot, otherBot]) {
    await named('mexerica_whatsapp_pace').insertOne({ _id: botId, v: 1, recent: [], chats: {} })
    await named('mexerica_whatsapp_wakes').insertOne({ _id: botId, nextWakeAt: null })
  }
  await named('mexerica_storage_deletions').insertMany([
    { _id: `${teamId}-d`, spaceId: `${teamId}-s`, fileIds: [`${teamId}-f`] },
    { _id: `${other.teamId}-d`, spaceId: `${other.teamId}-s`, fileIds: [], reason: 'r' },
    {
      _id: `${other.teamId}-d2`,
      spaceId: `${other.teamId}-s2`,
      fileIds: [],
      reason: 'r',
      payerUserId: other.owner,
    },
    {
      _id: `${other.teamId}-d3`,
      spaceId: `${other.teamId}-gone`,
      fileIds: [],
      reason: 'r',
      payerUserId: owner,
    },
  ])
  for (const app of ['cards', 'grants'])
    await named(`mexerica_device_app_${app}`).insertMany([
      { _id: `${teamId}-${app}`, teamId, userId: owner },
      { _id: `${other.teamId}-${app}`, teamId: other.teamId, userId: other.owner },
    ])
  await named('mexerica_device_app_human_turns').insertMany([
    { _id: `${owner}/s`, userId: owner },
    { _id: `${other.owner}/s`, userId: other.owner },
  ])

  return { owner, teamId, other, bot, otherBot, ours, theirs }
}

/** What the team's erasure waits for is over: its bot signed out and its stored file gone. */
async function stopWaiting({ teamId, other, bot }: Awaited<ReturnType<typeof newerRows>>) {
  await named('mexerica_whatsapp_numbers').replaceOne(
    { _id: bot },
    { retired: true, generation: 2 },
  )
  await named('mexerica_storage_files').deleteOne({ _id: `${teamId}-f` })
  // The bucket's row may go before the next pass (a retired one is cleaned up): the note stays.
  await named('mexerica_storage_connection_heads').deleteOne({ _id: `${teamId}:${other.owner}` })
  await named('mexerica_storage_connections').deleteOne({ _id: `${teamId}-c` })
}

// Each test makes its own people and teams in a database of its own: the sweep reads every
// team and account, so it must not reach another suite's.
describe.skipIf(!process.env.TEST_MONGODB_URI)("a team's Mexerica data", () => {
  beforeAll(async () => {
    // A connection another suite left open would keep its database: start a new one.
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    if (db().databaseName !== testDb) throw new Error('Not on this suite’s own database')
  })

  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('the ZIP carries no Mexerica secret nor private connection, and says what to set up again', async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await ownedTeam()
    const exported = await exportTeam(teamId)
    let bytes: Buffer

    try {
      bytes = readFileSync(exported.path)
    } finally {
      exported.dispose()
    }
    const files = unzipSync(bytes)
    const text = Object.values(files)
      .map((file) => strFromU8(file))
      .join('\n')
    const checklist = JSON.parse(strFromU8(files['not-migrated.json']!)) as Exclusion[]

    expect(text).not.toContain(`SECRET-${teamId}`)
    expect(text).not.toContain(`SECRET-${other.teamId}`)
    expect(text).not.toContain('person@example.com')
    // Which services each member connected is theirs: one line for the team, no inventory.
    expect(text).not.toContain('Notion')
    expect(checklist.filter((line) => line.category.startsWith('mexerica:'))).toEqual([
      expect.not.objectContaining({ sourceId: expect.anything() }),
      expect.objectContaining({ category: 'mexerica:connection-permissions' }),
      expect.objectContaining({ category: 'mexerica:voice-keys' }),
      expect.objectContaining({ category: 'mexerica:research-keys' }),
      expect.objectContaining({ category: 'mexerica:image-keys' }),
    ])
    expect(checklist.find((line) => line.category === 'mexerica:plugins-connection')).toBeDefined()
    expect(text).not.toMatch(/composio/i)

    // Import: a new team, nothing of Mexerica's copied, the checklist kept with the team.
    const archive = await validateTeamArchive(bytes)

    try {
      const { team } = await importTeam(archive, owner, owner)

      expect(await teamRows(team.id)).toEqual([0, 0, 0, 0, 0, 0])
      const imported = await db()
        .collection<{ reconnect: Exclusion[][] }>('team_migration_receipts')
        .findOne({ teamId: new ObjectId(team.id) })

      expect(imported?.reconnect.flat().map((line) => line.category)).toEqual(
        expect.arrayContaining([
          'mexerica:plugins-connection',
          'mexerica:connection-permissions',
          'mexerica:voice-keys',
          'mexerica:research-keys',
          'mexerica:image-keys',
        ]),
      )
    } finally {
      archive.dispose()
    }
  })

  test("a deleted team's data stays 30 days, then goes, and no other team's", async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await ownedTeam()
    const connection = await db()
      .collection('mexerica_composio_connections')
      .findOne({ teamId }, { projection: { _id: 1 } })
    const id = connection!._id.toHexString()

    // The owner's own names list holds names from every team they are in.
    await named('mexerica_connection_names').updateOne(
      { _id: `personal:${owner}:notion` },
      {
        $set: {
          entries: [
            { id, name: 'gone', number: 1, revision: 1 },
            { id: `team:${teamId}:${id}`, name: 'gone', number: 2, revision: 1 },
            { id: `team:${other.teamId}:x`, name: 'kept', number: 3, revision: 1 },
            { id: 'elsewhere', name: 'kept', number: 4, revision: 1 },
          ],
        },
      },
    )
    // A name given through the person's own list, which reads every team's connections.
    const scope = `personal:${owner}:composio-notion`
    const rename = async (name: string) => {
      const source = await composioNameSource('composio-notion', owner)
      const revision =
        (
          (await named('mexerica_connection_names').findOne({ _id: scope }))?.entries as
            { id: string; revision: number }[] | undefined
        )?.find((entry) => entry.id === id)?.revision ?? 0

      return connectionNames(scope, source!.label, source!.load, { id, name, revision })
    }
    const scopeIds = async () =>
      (
        ((await named('mexerica_connection_names').findOne({ _id: scope }))?.entries ?? []) as {
          id: string
        }[]
      ).map((entry) => entry.id)

    await rename('Notas')
    expect(await scopeIds()).toContain(id)
    // Rows saved under the team id in capital letters are the same team's.
    const capitals = teamId.toUpperCase()

    await db().collection('mexerica_composio_connections').insertOne({
      teamId: capitals,
      userId: owner,
      toolkit: 'slack',
      composioAccountId: 'acct-CAPITALS',
    })
    for (const name of [
      'mexerica_connection_policies',
      'mexerica_ai_gateway_usage',
      'mexerica_composio_action_log',
    ])
      await db().collection(name).insertOne({ teamId: capitals })
    // Which Gmail account each team used before stays for the other team only.
    await named('mexerica_gmail_account_owners').updateOne(
      { _id: owner },
      {
        $set: {
          legacy: [
            { teamId, accountId: null, frozenAt: new Date() },
            { teamId: other.teamId, accountId: null, frozenAt: new Date() },
          ],
        },
      },
    )
    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    const now = Date.now()

    // Its sign-ins are revoked as the team is deleted, so their names go when the list is opened.
    const source = await composioNameSource('composio-notion', owner)

    await connectionNames(scope, source!.label, source!.load)
    expect(await scopeIds()).not.toContain(id)
    expect(await rename('Novo').catch((error: unknown) => error)).toMatchObject({
      code: 'connection_not_found',
    })

    await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS - DAY), entries)
    expect(await teamRows(teamId)).toEqual([0, 1, 2, 1, 1, 1])

    const before = await named('mexerica_connection_names').findOne({
      _id: `personal:${owner}:notion`,
    })
    // A rename that comes while the provider revokes the connection finds nothing to name.
    let renamed: unknown

    whileRevoking = () =>
      rename('Outro').catch((error: unknown) => {
        renamed = error
      })
    const erased = await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + DAY), entries)

    whileRevoking = undefined
    expect(renamed).toMatchObject({ code: 'connection_not_found' })
    expect(await scopeIds()).not.toContain(id)
    expect(erased.failed).toBe(0)
    expect(await teamRows(teamId)).toEqual([0, 0, 0, 0, 0, 0])
    expect(revoked).toContain(`acct-SECRET-${teamId}`)
    expect(revoked).toContain('acct-CAPITALS')
    for (const name of [
      'mexerica_composio_connections',
      'mexerica_connection_policies',
      'mexerica_ai_gateway_usage',
      'mexerica_composio_action_log',
    ])
      expect([name, await count(name, { teamId: capitals })]).toEqual([name, 0])
    expect(
      (
        (await named('mexerica_gmail_account_owners').findOne({ _id: owner }))?.legacy as {
          teamId: string
        }[]
      ).map((entry) => entry.teamId),
    ).toEqual([other.teamId])
    expect(await receipt(`team:${teamId}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(await teamRows(other.teamId)).toEqual([1, 1, 2, 1, 1, 1])
    const names = await named('mexerica_connection_names').findOne({
      _id: `personal:${owner}:notion`,
    })

    expect((names?.entries as { id: string }[]).map((entry) => entry.id)).toEqual([
      `team:${other.teamId}:x`,
      'elsewhere',
    ])
    // A rename that read the list before cannot write the names back.
    expect(names?.revision).toBeGreaterThan(before?.revision as number)
    // The person's own data outside the team stays until their account goes.
    expect(await accountRows(owner)).toEqual([0, 1, 0, 0, 1, 1, 1])
  })

  test("a deleted account's data goes when due, again while the account lives, and no one else's", async () => {
    const { owner } = await ownedTeam()
    const other = await ownedTeam()
    const now = Date.now()
    const at = (days: number) => new Date(now + TEAM_RETENTION_MS + days * DAY)

    await named('account_deletion_requests').insertOne({
      _id: owner,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now + TEAM_RETENTION_MS),
      status: 'requested',
      updatedAt: new Date(now),
    })
    await eraseDueMexericaData(new Date(now + DAY), entries)
    // Only its own sign-ins close on the request: the sweep queues their revocation.
    expect(await accountRows(owner)).toEqual([0, 1, 1, 1, 1, 1, 1])

    expect(await eraseDueMexericaData(at(1), entries)).toMatchObject({ failed: 0 })
    // Everything but the mark that keeps new sign-ins out while the account can sign in.
    expect(await accountRows(owner)).toEqual([0, 0, 0, 0, 0, 0, 1])
    expect(await named('mexerica_composio_members').findOne({ _id: owner })).toMatchObject({
      removedAt: expect.any(Date),
    })
    expect(await receipt(`account:${owner}`)).not.toMatchObject({ erasedAt: expect.anything() })

    // Something written meanwhile goes on the next pass.
    await named('mexerica_reaction_preferences').insertOne({ _id: owner, mode: 'off' })
    await eraseDueMexericaData(at(1.5), entries)
    expect(await named('mexerica_reaction_preferences').countDocuments({ _id: owner })).toBe(1)
    await eraseDueMexericaData(at(2.5), entries)
    expect(await named('mexerica_reaction_preferences').countDocuments({ _id: owner })).toBe(0)

    // Once the account itself is gone, the last mark goes and the receipt is final.
    await users().deleteOne({ _id: new ObjectId(owner) })
    await eraseDueMexericaData(at(4), entries)
    expect(await accountRows(owner)).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(await receipt(`account:${owner}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(await accountRows(other.owner)).toEqual([1, 1, 1, 1, 1, 1, 1])
  })

  test("deleting a team after a member's erasure is final leaves nothing of them past the team's", async () => {
    const { owner, teamId } = await ownedTeam()
    const gone = await person()
    const now = Date.now()
    const at = (days: number) => new Date(now + TEAM_RETENTION_MS + days * DAY)

    await teams().updateOne({ _id: new ObjectId(teamId) }, {
      $push: { members: { userId: new ObjectId(gone), role: 'member', joinedAt: new Date() } },
    } as never)
    await users().deleteOne({ _id: new ObjectId(gone) })
    await named('account_deletion_requests').insertOne({
      _id: gone,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now),
      status: 'requested',
      updatedAt: new Date(now),
    })
    await eraseDueMexericaData(new Date(now + DAY), entries)
    await eraseDueMexericaData(new Date(now + 3 * DAY), entries)
    expect(await receipt(`account:${gone}`)).toMatchObject({ erasedAt: expect.any(Date) })

    // Nothing of theirs comes back when the team is deleted, nor after.
    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    expect(await count('mexerica_composio_members', { _id: gone })).toBe(0)
    expect(await count('mexerica_composio_departures', { userId: gone })).toBe(0)
    expect(await count('mexerica_composio_departures', { userId: owner })).toBe(1)
    expect((await eraseDueMexericaData(at(1), entries)).failed).toBe(0)
    expect(await receipt(`team:${teamId}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(await count('mexerica_composio_members', { _id: gone })).toBe(0)
    expect(await count('mexerica_composio_departures', { userId: gone })).toBe(0)
    expect(await count('mexerica_composio_members', { _id: owner })).toBe(1)

    // A team deletion that ran alongside the erasure wrote them after the receipt: the next pass.
    await named('mexerica_composio_members').insertOne({ _id: gone, revision: 1 })
    await named('mexerica_composio_departures').insertOne({
      _id: `${teamId}:${gone}`,
      teamId,
      userId: gone,
    })
    expect((await eraseDueMexericaData(new Date(), entries)).failed).toBe(0)
    expect(await count('mexerica_composio_members', { _id: gone })).toBe(0)
    expect(await count('mexerica_composio_departures', { userId: gone })).toBe(0)
    expect(await count('mexerica_composio_members', { _id: owner })).toBe(1)
  })

  test('what came back after many accounts were erased goes in bounded batches', async () => {
    const ids = Array.from({ length: 1001 }, () => new ObjectId().toHexString())
    const kept = new ObjectId().toHexString()
    // As a receipt is written: without it, this and later passes would run every eraser for them.
    const covered = entries.filter((entry) => entry.eraseAccount).map((entry) => entry.collection)

    await named('mexerica_data_erasures').insertMany(
      ids.map((id) => ({ _id: `account:${id}`, erasedAt: new Date(), covered })),
    )
    await named('mexerica_composio_members').insertMany(
      [...ids, kept].map((id) => ({ _id: id, revision: 1 })),
    )
    await named('mexerica_composio_departures').insertMany(
      [...ids, kept].map((id) => ({ _id: `t:${id}`, teamId: 't', userId: id })),
    )
    await eraseDueMexericaData(new Date(), entries)
    expect(await count('mexerica_composio_members', { _id: { $in: ids } })).toBe(0)
    expect(await count('mexerica_composio_departures', { userId: { $in: ids } })).toBe(0)
    expect(await count('mexerica_composio_members', { _id: kept })).toBe(1)
    expect(await count('mexerica_composio_departures', { userId: kept })).toBe(1)
  })

  test('a failing eraser holds back neither the others nor the next team', async () => {
    const failing = await ownedTeam()
    const next = await ownedTeam()
    const now = Date.now()

    // A revocation the provider deferred: the team is not done until it is confirmed.
    await db()
      .collection('mexerica_composio_connection_pending')
      .insertOne({
        _id: `state-${failing.teamId}`,
        teamId: failing.teamId,
        userId: failing.owner,
        toolkit: 'notion',
        serviceName: 'Notion',
        composioAccountId: 'acct-deferred',
        authConfigId: 'ac',
        expiresAt: new Date(0),
        attempts: 1,
        nextAttemptAt: new Date(now + 400 * DAY),
      } as never)
    // Its own bucket goes on this failing pass: the receipt's note must outlive the retry.
    await named('mexerica_storage_connections').insertOne({
      _id: `${failing.teamId}-c`,
      teamId: failing.teamId,
      userId: failing.owner,
    })
    for (const team of [failing, next]) await deleteTeam(team.teamId, team.owner)
    const due = new Date(now + TEAM_RETENTION_MS + DAY)

    expect(await eraseDueMexericaData(due, entries)).toMatchObject({ failed: 1 })
    expect(await teamRows(failing.teamId)).toEqual([0, 0, 0, 0, 0, 0])
    expect(await teamRows(next.teamId)).toEqual([0, 0, 0, 0, 0, 0])
    expect(await receipt(`team:${failing.teamId}`)).toMatchObject({
      attempts: 1,
      nextAttemptAt: expect.any(Date),
    })
    expect(await receipt(`team:${failing.teamId}`)).not.toMatchObject({
      erasedAt: expect.anything(),
    })
    // It waits before the next try, so later candidates take its turn.
    expect(await eraseDueMexericaData(due, entries)).toMatchObject({ failed: 0 })

    await db()
      .collection('mexerica_composio_connection_pending')
      .deleteOne({ _id: `state-${failing.teamId}` } as never)
    await eraseDueMexericaData(new Date(due.getTime() + 2 * DAY), entries)
    expect(await receipt(`team:${failing.teamId}`)).toMatchObject({
      erasedAt: expect.any(Date),
      notes: ['own_buckets_kept_by_owner'],
    })
    expect(await receipt(`team:${next.teamId}`)).not.toHaveProperty('notes')
  })

  test('an account that goes during a run gets one more full pass before it is final', async () => {
    const { owner } = await ownedTeam()
    const now = Date.now()
    const due = new Date(now + TEAM_RETENTION_MS + DAY)
    // The operator erases the account while the run goes, after the members' mark was kept.
    const racing = [
      ...entries,
      {
        collection: 'race',
        holds: '',
        exported: false as const,
        why: '',
        eraseAccount: async (userId: string) => {
          await users().deleteOne({ _id: new ObjectId(userId) })
          await named('mexerica_reaction_preferences').insertOne({ _id: userId, mode: 'off' })
        },
      },
    ]

    await named('account_deletion_requests').insertOne({
      _id: owner,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now + TEAM_RETENTION_MS),
      status: 'requested',
      updatedAt: new Date(now),
    })
    await eraseDueMexericaData(due, racing)
    expect(await receipt(`account:${owner}`)).not.toMatchObject({ erasedAt: expect.anything() })
    expect(await named('mexerica_composio_members').countDocuments({ _id: owner })).toBe(1)

    // The next run starts with the account gone, so nothing is left after it.
    await eraseDueMexericaData(due, entries)
    expect(await accountRows(owner)).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(await named('mexerica_reaction_preferences').countDocuments({ _id: owner })).toBe(0)
    expect(await receipt(`account:${owner}`)).toMatchObject({ erasedAt: expect.any(Date) })
  })

  test('a name goes with its sign-in, and an older name left without one goes with the team', async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await ownedTeam()
    const scope = `personal:${owner}:composio-notion`

    // A member of that team too: the departure sweep that starts with the server ends the sign-in
    // of anyone who is not.
    await teams().updateOne(
      { _id: new ObjectId(other.teamId) },
      {
        $push: {
          members: { userId: new ObjectId(owner), role: 'ADMINISTRATOR', joinedAt: new Date() },
        },
      },
    )
    const signIn = (team: string) =>
      db()
        .collection('mexerica_composio_connections')
        .insertOne({
          teamId: team,
          userId: owner,
          toolkit: 'notion',
          identity: team,
          composioAccountId: `acct-${new ObjectId().toHexString()}`,
          createdAt: new Date(),
        })
        .then(({ insertedId }) => insertedId.toHexString())
    const [disconnected, older, kept] = [
      await signIn(teamId),
      await signIn(teamId),
      await signIn(other.teamId),
    ]
    const nameAll = async () => {
      const source = await composioNameSource('composio-notion', owner)

      await connectionNames(scope, source!.label, source!.load)
      for (const id of [disconnected, older, kept]) {
        const list = await named('mexerica_connection_names').findOne({ _id: scope })
        const entry = (list?.entries as { id: string; revision: number }[]).find(
          (row) => row.id === id,
        )

        await connectionNames(scope, source!.label, source!.load, {
          id,
          name: `Nome ${id}`,
          revision: entry!.revision,
        })
      }
    }
    const scopeIds = async () =>
      (
        ((await named('mexerica_connection_names').findOne({ _id: scope }))?.entries ?? []) as {
          id: string
        }[]
      ).map((entry) => entry.id)

    await nameAll()
    // The member disconnects one through the route.
    const routes = createComposioConnectionRoutes(
      {
        mexericaComposioCatalog: true,
        mexericaConnectionNames: true,
        composio: { apiKey: 'fixture' },
      },
      {
        remove: (_team: string, _user: string, id: string) =>
          db()
            .collection('mexerica_composio_connections')
            .deleteOne({ _id: new ObjectId(id) }),
      } as never,
    )
    const app = new Hono<{ Variables: TeamAuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', teamId)
      c.set('userId', owner)
      c.set('sessionId', 'fixture-session')
      await next()
    })
    app.route('/connections', routes.team)
    expect((await app.request(`/connections/${disconnected}`, { method: 'DELETE' })).status).toBe(
      204,
    )
    expect(await scopeIds()).not.toContain(disconnected)
    // One gone before names went with their sign-ins leaves its name behind.
    await db()
      .collection('mexerica_composio_connections')
      .deleteOne({ _id: new ObjectId(older) })
    expect(await scopeIds()).toContain(older)
    // Someone who was never in the team keeps even a name with no sign-in left.
    const stranger = await person()
    const strangerScope = `personal:${stranger}:composio-notion`
    const strangerOrphan = new ObjectId().toHexString()

    await named('mexerica_connection_names').insertOne({
      _id: strangerScope,
      revision: 1,
      nextNumber: 2,
      entries: [{ id: strangerOrphan, number: 1, name: 'Dele', revision: 1 }],
    })

    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    const erased = await eraseDueMexericaData(
      new Date(Date.now() + TEAM_RETENTION_MS + DAY),
      entries,
    )

    expect(erased.failed).toBe(0)
    expect(await scopeIds()).toEqual([kept])
    expect(
      (await named('mexerica_connection_names').findOne({ _id: strangerScope }))?.entries,
    ).toMatchObject([{ id: strangerOrphan }])
  })

  test('a sign-in written while the team is erased keeps the receipt back until it is gone', async () => {
    const { owner, teamId } = await ownedTeam()

    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    const due = new Date(Date.now() + TEAM_RETENTION_MS + DAY)

    // A completion that passed its checks before the team was deleted writes during the erasure.
    await db().collection('mexerica_composio_connections').insertOne({
      teamId,
      userId: owner,
      toolkit: 'notion',
      composioAccountId: 'acct-EARLY',
    })
    whileRevoking = async () => {
      whileRevoking = undefined
      await db().collection('mexerica_composio_connections').insertOne({
        teamId,
        userId: owner,
        toolkit: 'slack',
        composioAccountId: 'acct-LATE',
      })
    }
    const first = await eraseDueMexericaData(due, entries)

    whileRevoking = undefined
    expect(first.failed).toBe(1)
    expect(await receipt(`team:${teamId}`)).not.toMatchObject({ erasedAt: expect.anything() })

    const second = await eraseDueMexericaData(new Date(due.getTime() + 30 * DAY), entries)

    expect(second.failed).toBe(0)
    expect(revoked).toContain('acct-LATE')
    expect(await count('mexerica_composio_connections', { teamId })).toBe(0)
    expect(await receipt(`team:${teamId}`)).toMatchObject({ erasedAt: expect.any(Date) })
  })

  test('a departure revocation not yet confirmed keeps the receipt back, then the marks go', async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await ownedTeam()
    const due = new Date(Date.now() + TEAM_RETENTION_MS + DAY)
    const mark = (team: string, user: string) => ({
      _id: `${team}:${user}`,
      teamId: team,
      userId: user,
      via: 'team_deleted',
      departedAt: new Date(),
    })

    await named('mexerica_composio_departures').insertMany([
      mark(teamId, owner),
      mark(other.teamId, other.owner),
    ])
    await named('mexerica_composio_revocations').insertOne({
      _id: 'acct-OPEN',
      teamId,
      userId: owner,
      via: 'team_deleted',
      attempts: 12,
      failedAt: new Date(),
    })
    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    expect((await eraseDueMexericaData(due, entries)).failed).toBeGreaterThan(0)
    expect(await receipt(`team:${teamId}`)).not.toMatchObject({ erasedAt: expect.anything() })

    await named('mexerica_composio_revocations').deleteOne({ _id: 'acct-OPEN' })
    expect((await eraseDueMexericaData(new Date(due.getTime() + 30 * DAY), entries)).failed).toBe(0)
    expect(await receipt(`team:${teamId}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(await count('mexerica_composio_departures', { teamId })).toBe(0)
    expect(await count('mexerica_composio_departures', { teamId: other.teamId })).toBe(1)
  })

  test("a team's WhatsApp sign-ins wait for their sign-out, then every attempt of its own bots goes", async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await ownedTeam()
    const bot = `bot-${teamId}`
    const near = `${bot}x`

    await db()
      .collection('agent_conversations')
      .insertMany([
        { sessionId: bot, teamId, userId: owner },
        // A conversation id is the client's: this one spells another team's attempt account.
        { sessionId: `${near}#1`, teamId, userId: owner },
        { sessionId: near, teamId: other.teamId, userId: other.owner },
      ])
    await named('mexerica_whatsapp_numbers').insertMany([
      { _id: bot, teamId: teamId.toUpperCase(), ownerId: owner, state: 'connected', generation: 2 },
      { _id: near, teamId: other.teamId, ownerId: other.owner, state: 'connected', generation: 1 },
      // A legacy record named like the conversation, which the bridge never let write a session.
      { _id: `${near}#1`, retired: true, generation: 0 },
    ])
    for (const account of [bot, `${bot}#1`, `${bot}#2`, `${bot}#3`, near, `${near}#1`])
      await named('mexerica_whatsapp_sessions').insertOne({ _id: account, account, key: 'creds' })
    await named('mexerica_composio_setup_requests').insertMany([
      { _id: `${teamId}-req`, teamId, userId: other.owner, toolkit: 'notion' },
      { _id: `${other.teamId}-req`, teamId: other.teamId, userId: other.owner, toolkit: 'notion' },
    ])
    const sessions = async () =>
      (
        await named('mexerica_whatsapp_sessions')
          .find({ account: { $regex: `^bot-(${teamId}|${other.teamId})` } })
          .toArray()
      )
        .map((row) => String(row.account))
        .sort((a, b) => a.localeCompare(b))

    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    const due = new Date(Date.now() + TEAM_RETENTION_MS + DAY)

    // Still signed in: nothing of it goes, and the team has no receipt.
    expect((await eraseDueMexericaData(due, entries)).failed).toBe(1)
    expect(await sessions()).toHaveLength(6)
    expect(await receipt(`team:${teamId}`)).not.toMatchObject({ erasedAt: expect.anything() })

    // WhatsApp's sweep signs it out at the bridge and leaves only its retired mark.
    await named('mexerica_whatsapp_numbers').replaceOne(
      { _id: bot },
      { retired: true, generation: 3 },
    )
    expect((await eraseDueMexericaData(new Date(due.getTime() + 30 * DAY), entries)).failed).toBe(0)
    expect(await sessions()).toEqual([near, `${near}#1`])
    expect(await receipt(`team:${teamId}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(
      await named('mexerica_composio_setup_requests').countDocuments({
        _id: { $in: [`${teamId}-req`, `${other.teamId}-req`] },
      }),
    ).toBe(1)
    expect(await named('mexerica_whatsapp_numbers').findOne({ _id: near })).toMatchObject({
      state: 'connected',
    })
  })

  test("a person's leftover WhatsApp attempts go with the account while the team lives on", async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await ownedTeam()
    const bot = `bot-${owner}`
    const now = Date.now()

    await db()
      .collection('agent_conversations')
      .insertOne({ sessionId: bot, teamId, userId: owner })
    await named('mexerica_whatsapp_numbers').insertMany([
      // Retired before every attempt was cleared: a cut pairing left attempt 2.
      { _id: bot, retired: true, generation: 4 },
      // Saved before ids with '#' were refused; the bridge never let it write a session.
      {
        _id: `${bot}#1`,
        teamId: other.teamId,
        ownerId: other.owner,
        state: 'connected',
        generation: 0,
      },
    ])
    for (const account of [`${bot}#1`, `${bot}#2`])
      await named('mexerica_whatsapp_sessions').insertOne({ _id: account, account, key: 'creds' })
    await named('account_deletion_requests').insertOne({
      _id: owner,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now + TEAM_RETENTION_MS),
      status: 'requested',
      updatedAt: new Date(now),
    })
    await users().deleteOne({ _id: new ObjectId(owner) })

    await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + DAY), entries)
    expect(
      (
        await named('mexerica_whatsapp_sessions')
          .find({ account: { $regex: `^${bot}` } })
          .toArray()
      ).map((row) => row.account),
    ).toEqual([])
    expect(await receipt(`account:${owner}`)).toMatchObject({ erasedAt: expect.any(Date) })
  })

  test('a pack notice written while its person is erased is taken back', async () => {
    const { owner, teamId } = await ownedTeam()
    const other = await person()
    const scope = `teams/${teamId}`
    const notices = named('mexerica_skill_pack_updates')
    const notice = (id: string, at: string, userIds: string[]) => ({
      _id: id,
      scope: at,
      teamId,
      packId: 'p',
      latestCommit: 'c',
      names: ['a'],
      userIds,
      seenBy: [] as string[],
      pushedFor: null,
      checkedAt: new Date(),
    })

    await teams().updateOne({ _id: new ObjectId(teamId) }, {
      $push: { members: { userId: new ObjectId(other), role: 'member', joinedAt: new Date() } },
    } as never)
    // The person and their erasure both happen between the check and the write.
    const lateWrite = onlyLiveSkillNotices(async (row: ReturnType<typeof notice>) => {
      await users().deleteOne({ _id: new ObjectId(other) })
      await notices.replaceOne({ _id: row._id }, row, { upsert: true })
    })

    await lateWrite(notice(`${scope}|p`, scope, [owner, other]))
    expect(await notices.findOne({ _id: `${scope}|p` })).toMatchObject({ userIds: [owner] })
    await users().insertOne({ _id: new ObjectId(other), email: `${other}@example.com` } as never)
    await lateWrite(notice(`${scope}/users/${other}|p`, `${scope}/users/${other}`, [other]))
    expect(await notices.countDocuments({ _id: `${scope}/users/${other}|p` })).toBe(0)

    // A writer stopped right after its write: the next erasure pass takes it back.
    await users().insertOne({ _id: new ObjectId(other), email: `${other}@example.com` } as never)
    const stopped = onlyLiveSkillNotices(async (row: ReturnType<typeof notice>) => {
      await users().deleteOne({ _id: new ObjectId(other) })
      await notices.replaceOne({ _id: row._id }, row, { upsert: true })
      throw new Error('stopped')
    })

    await expect(
      stopped(notice(`${scope}/users/${other}|q`, `${scope}/users/${other}`, [other])),
    ).rejects.toThrow('stopped')
    await expect(stopped(notice(`${scope}|q`, scope, [owner, other]))).rejects.toThrow('stopped')
    expect(await notices.countDocuments({ _id: `${scope}/users/${other}|q` })).toBe(1)
    await eraseDueMexericaData(new Date(), entries)
    expect(await notices.countDocuments({ _id: `${scope}/users/${other}|q` })).toBe(0)
    expect(await notices.findOne({ _id: `${scope}|q` })).toMatchObject({ userIds: [owner] })

    // Someone gone who is left only in seenBy goes too.
    await notices.insertOne({ ...notice(`${scope}|s`, scope, [owner]), seenBy: [owner, other] })
    await eraseDueMexericaData(new Date(), entries)
    expect(await notices.findOne({ _id: `${scope}|s` })).toMatchObject({ seenBy: [owner] })

    // A team deleted within its 30 days keeps its notices until then, but none of an account gone.
    const kept = await ownedTeam()
    const keptScope = `teams/${kept.teamId}`
    const keptNotice = (id: string, at: string, userIds: string[]) => ({
      ...notice(id, at, userIds),
      teamId: kept.teamId,
    })

    await notices.insertMany([
      { ...keptNotice(`${keptScope}|p`, keptScope, [kept.owner]), seenBy: [kept.owner, other] },
      keptNotice(`${keptScope}/users/${other}|p`, `${keptScope}/users/${other}`, [other]),
    ])
    expect(await deleteTeam(kept.teamId, kept.owner)).toBe('deleted')
    await eraseDueMexericaData(new Date(), entries)
    expect(await notices.findOne({ _id: `${keptScope}|p` })).toMatchObject({
      userIds: [kept.owner],
      seenBy: [kept.owner],
    })
    expect(await notices.countDocuments({ _id: `${keptScope}/users/${other}|p` })).toBe(0)
  })

  test("a big team's orphan names go in bounded batches", async () => {
    const { owner, teamId } = await ownedTeam()
    const orphan = new ObjectId().toHexString()
    const scope = `personal:${owner}:composio-notion`
    const crowd = Array.from({ length: 1600 }, () => new ObjectId())

    await named('mexerica_connection_names').insertOne({
      _id: scope,
      revision: 1,
      nextNumber: 2,
      entries: [{ id: orphan, number: 1, name: 'Velho', revision: 1 }],
    })
    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    // The deletion marks each member in a transaction of their own, up to a minute for a team this big:
    // the rows it leaves for the others are written at once here.
    await teams().updateOne({ _id: new ObjectId(teamId) }, {
      $push: {
        members: {
          $each: crowd.map((userId) => ({ userId, role: 'member', joinedAt: new Date() })),
        },
      },
    } as never)
    await named('mexerica_composio_members').insertMany(
      crowd.map((id) => ({ _id: id.toHexString(), revision: 1 })),
    )
    await named('mexerica_composio_departures').insertMany(
      crowd.map((id) => ({
        _id: `${teamId}:${id.toHexString()}`,
        teamId,
        userId: id.toHexString(),
        via: 'team_deleted',
        departedAt: new Date(),
      })),
    )
    expect(
      (await eraseDueMexericaData(new Date(Date.now() + TEAM_RETENTION_MS + DAY), entries)).failed,
    ).toBe(0)
    expect((await named('mexerica_connection_names').findOne({ _id: scope }))?.entries).toEqual([])
  })

  test("newer Mexerica data goes with its team, and no one else's", async () => {
    const rows = await newerRows()
    const { owner, teamId, other, bot, otherBot, ours } = rows

    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    const due = new Date(Date.now() + TEAM_RETENTION_MS + DAY)

    // Still signed in, and a stored file waits for storage to remove its bytes.
    expect((await eraseDueMexericaData(due, entries)).failed).toBe(1)
    expect(await count('mexerica_whatsapp_messages', { botId: bot })).toBe(1)
    expect(await count('mexerica_storage_spaces', { teamId })).toBe(1)
    expect(await count('mexerica_storage_connections', { teamId })).toBe(1)
    expect(await count('mexerica_storage_connection_heads', { teamId })).toBe(1)
    expect(await count('mexerica_chat_setting_proposals', { teamId })).toBe(0)
    // A pack round begun before the deletion writes nothing for the deleted team.
    await defaultWatchDeps.write({
      _id: `${ours}|late`,
      scope: ours,
      teamId,
      packId: 'late',
      latestCommit: 'c',
      names: ['a'],
      userIds: [owner],
      seenBy: [],
      pushedFor: null,
      checkedAt: new Date(),
    })
    expect(await count('mexerica_skill_pack_updates', { _id: `${ours}|late` })).toBe(0)

    await stopWaiting(rows)
    // The bots' pace and wake records were still there: one more pass must find none.
    expect((await eraseDueMexericaData(new Date(due.getTime() + 30 * DAY), entries)).failed).toBe(1)
    expect(await receipt(`team:${teamId}`)).not.toMatchObject({ erasedAt: expect.anything() })
    expect((await eraseDueMexericaData(new Date(due.getTime() + 31 * DAY), entries)).failed).toBe(0)
    // The team kept files in a bucket of its own: what is left there stays with its owner.
    expect(await receipt(`team:${teamId}`)).toMatchObject({
      erasedAt: expect.any(Date),
      notes: ['own_buckets_kept_by_owner'],
    })
    for (const name of ['inboxes', 'contacts', 'messages']) {
      expect(await count(`mexerica_whatsapp_${name}`, { botId: bot })).toBe(0)
      expect(await count(`mexerica_whatsapp_${name}`, { botId: otherBot })).toBe(1)
    }
    for (const name of ['pace', 'wakes']) {
      expect(await count(`mexerica_whatsapp_${name}`, { _id: bot })).toBe(0)
      expect(await count(`mexerica_whatsapp_${name}`, { _id: otherBot })).toBe(1)
    }
    expect(await count('mexerica_storage_deletions', { spaceId: `${teamId}-s` })).toBe(0)
    expect(await count('mexerica_storage_deletions', { spaceId: `${other.teamId}-s` })).toBe(1)
    expect(await count('mexerica_storage_deletions', { reason: 'r' })).toBe(3)
    // A first use that ran past the receipt leaves a space and a bot's request: the next pass takes
    // the request before the space that finds it.
    await named('mexerica_storage_spaces').insertOne({ _id: `${teamId}-late-s`, teamId })
    await named('mexerica_storage_deletions').insertOne({
      _id: `${teamId}-late-d`,
      spaceId: `${teamId}-late-s`,
      reason: 'tarde',
    })
    await eraseDueMexericaData(new Date(due.getTime() + 32 * DAY), entries)
    expect(await count('mexerica_storage_spaces', { _id: `${teamId}-late-s` })).toBe(0)
    expect(await count('mexerica_storage_deletions', { _id: `${teamId}-late-d` })).toBe(0)
    for (const app of ['cards', 'grants']) {
      expect(await count(`mexerica_device_app_${app}`, { teamId })).toBe(0)
      expect(await count(`mexerica_device_app_${app}`, { teamId: other.teamId })).toBe(1)
    }
    expect(await count('mexerica_storage_spaces', { teamId })).toBe(0)
    expect(await count('mexerica_storage_connections', { teamId })).toBe(0)
    expect(await count('mexerica_storage_connections', { userId: other.owner })).toBe(1)
    expect(await count('mexerica_storage_connection_heads', { teamId })).toBe(0)
    expect(await count('mexerica_storage_connection_heads', { userId: other.owner })).toBe(1)
    expect(await count('mexerica_storage_connection_heads', { teamId: other.teamId })).toBe(1)
    expect(await count('mexerica_skill_pack_installs', { _id: { $regex: `^${ours}` } })).toBe(0)
    expect(await count('mexerica_skill_pack_updates', { teamId })).toBe(0)
  })

  test("newer Mexerica data goes with its person, and no one else's", async () => {
    const seeded = await newerRows()
    const { owner, teamId, other, theirs } = seeded

    // Their own team is deleted and erased before.
    await stopWaiting(seeded)
    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    await eraseDueMexericaData(new Date(Date.now() + TEAM_RETENTION_MS + DAY), entries)

    // The person's account: only their own rows and mentions go, in a team that lives on.
    const now = Date.now()

    await named('account_deletion_requests').insertOne({
      _id: owner,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now + TEAM_RETENTION_MS),
      status: 'requested',
      updatedAt: new Date(now),
    })
    // A membership left behind in a team that lives on.
    await teams().updateOne({ _id: new ObjectId(other.teamId) }, {
      $push: { members: { userId: new ObjectId(owner), role: 'member', joinedAt: new Date() } },
    } as never)
    await users().deleteOne({ _id: new ObjectId(owner) })
    // A team's storage that still names the person, or needs their bucket: the account waits.
    await named('mexerica_storage_connections').insertOne({
      _id: `${owner}-c`,
      teamId: other.teamId,
      userId: owner,
    })
    await named('mexerica_storage_connection_heads').insertOne({
      _id: `${other.teamId}:${owner}`,
      teamId: other.teamId,
      userId: owner,
      connectionId: `${owner}-c`,
    })
    await named('mexerica_storage_usage').insertMany([
      { _id: owner, bytes: 5, reserved: 0 },
      { _id: other.owner, bytes: 7, reserved: 0 },
    ])
    const rows: [string, { _id: string } & Record<string, unknown>][] = [
      ['files', { _id: `${other.teamId}-f`, teamId: other.teamId, createdBy: { userId: owner } }],
      [
        'spaces',
        {
          _id: `${other.teamId}-s`,
          teamId: other.teamId,
          payerUserId: other.owner,
          location: { provider: 's3', connectionId: `${owner}-c` },
        },
      ],
      [
        'connection_heads',
        {
          _id: `${other.teamId}:${other.owner}-x`,
          teamId: other.teamId,
          userId: other.owner,
          connectionId: `${owner}-c`,
        },
      ],
    ]

    for (const [at, [name, row]] of rows.entries()) {
      await named(`mexerica_storage_${name}`).insertOne(row)
      await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + (1 + at * 9) * DAY), entries)
      expect(await receipt(`account:${owner}`)).not.toMatchObject({ erasedAt: expect.anything() })
      expect(await count('mexerica_storage_connections', { userId: owner })).toBe(1)
      expect(await count('mexerica_storage_connection_heads', { userId: owner })).toBe(1)
      // Still counted for the person: a space they pay for would write it back.
      expect(await count('mexerica_storage_usage', { _id: owner })).toBe(1)
      await named(`mexerica_storage_${name}`).deleteOne({ _id: row._id })
    }
    // A bot's reason in a space on the person's bucket is blanked; another space's stays.
    expect(
      await count('mexerica_storage_deletions', { _id: `${other.teamId}-d`, reason: '' }),
    ).toBe(1)
    expect(
      await count('mexerica_storage_deletions', { _id: `${other.teamId}-d2`, reason: 'r' }),
    ).toBe(1)
    expect(
      await count('mexerica_storage_deletions', { _id: `${other.teamId}-d3`, reason: '' }),
    ).toBe(1)
    expect(await count('mexerica_storage_deletions', { payerUserId: owner })).toBe(0)
    expect(await count('mexerica_storage_deletions', { payerUserId: other.owner })).toBe(1)
    await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + 30 * DAY), entries)
    expect(await receipt(`account:${owner}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(await count('mexerica_storage_connections', { userId: owner })).toBe(0)
    expect(await count('mexerica_storage_connection_heads', { userId: owner })).toBe(0)
    expect(await count('mexerica_storage_usage', { _id: owner })).toBe(0)
    expect(await count('mexerica_storage_usage', { _id: other.owner })).toBe(1)
    // A pack round begun before writes neither the person's notice nor their id in a shared one.
    const late = {
      packId: 'late',
      latestCommit: 'c',
      names: ['a'],
      seenBy: [],
      pushedFor: null,
      checkedAt: new Date(),
      teamId: other.teamId,
    }

    await defaultWatchDeps.write({
      ...late,
      _id: `${theirs}/users/${owner}|late`,
      scope: `${theirs}/users/${owner}`,
      userIds: [owner],
    })
    await defaultWatchDeps.write({
      ...late,
      _id: `${theirs}|late`,
      scope: theirs,
      userIds: [owner, other.owner],
    })
    expect(
      await count('mexerica_skill_pack_updates', { _id: `${theirs}/users/${owner}|late` }),
    ).toBe(0)
    expect(
      await named('mexerica_skill_pack_updates').findOne({ _id: `${theirs}|late` }),
    ).toMatchObject({
      userIds: [other.owner],
    })
    expect(
      (
        await named('mexerica_skill_pack_installs')
          .find({ _id: { $regex: `^${theirs}` } })
          .toArray()
      )
        .map((row) => row._id)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([`${theirs}/users/${other.owner}|d`, `${theirs}|a`])
    expect(
      await named('mexerica_skill_pack_updates').findOne({ _id: `${theirs}|p` }),
    ).toMatchObject({
      userIds: [other.owner],
      seenBy: [],
    })
    expect(
      await named('mexerica_chat_setting_proposals').findOne({ _id: `${other.teamId}-p` }),
    ).not.toHaveProperty('decidedBy')
    expect(await count('mexerica_transcription_usage', { userId: owner })).toBe(0)
    expect(await count('mexerica_device_app_human_turns', { userId: owner })).toBe(0)
    expect(await count('mexerica_storage_connection_heads', { userId: owner })).toBe(0)
    expect(await count('mexerica_storage_connection_heads', { userId: other.owner })).toBe(1)
    expect(await count('mexerica_device_app_human_turns', { userId: other.owner })).toBe(1)
    expect(await count('mexerica_device_app_grants', { userId: other.owner })).toBe(1)
    expect(await count('mexerica_transcription_usage', { userId: other.owner })).toBe(1)
  })

  test("a storage write that ran past a person's receipt goes on the next pass, and no one else's", async () => {
    const { owner } = await ownedTeam()
    const other = await ownedTeam()
    const now = Date.now()

    await named('mexerica_storage_connections').insertOne({
      _id: `${other.teamId}-c`,
      teamId: other.teamId,
      userId: other.owner,
    })
    await named('account_deletion_requests').insertOne({
      _id: owner,
      email: '',
      requestedAt: new Date(now),
      dueAt: new Date(now + TEAM_RETENTION_MS),
      status: 'requested',
      updatedAt: new Date(now),
    })
    await users().deleteOne({ _id: new ObjectId(owner) })
    await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + 30 * DAY), entries)
    expect(await receipt(`account:${owner}`)).toMatchObject({ erasedAt: expect.any(Date) })
    // A storage write already running when the receipt was given leaves rows; the next pass takes them.
    await named('mexerica_storage_connections').insertOne({
      _id: `${owner}-late`,
      teamId: other.teamId,
      userId: owner,
    })
    await named('mexerica_storage_connection_heads').insertOne({
      _id: `${other.teamId}:${owner}`,
      teamId: other.teamId,
      userId: owner,
      connectionId: `${owner}-late`,
    })
    await named('mexerica_storage_spaces').insertOne({
      _id: `${owner}-late-s`,
      teamId: other.teamId,
      payerUserId: owner,
    })
    await named('mexerica_storage_usage').insertOne({ _id: owner, bytes: 0, reserved: 3 })
    await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + 31 * DAY), entries)
    expect(await count('mexerica_storage_connections', { userId: owner })).toBe(0)
    expect(await count('mexerica_storage_connection_heads', { userId: owner })).toBe(0)
    expect(await count('mexerica_storage_spaces', { payerUserId: owner })).toBe(0)
    expect(await count('mexerica_storage_usage', { _id: owner })).toBe(0)
    expect(await count('mexerica_storage_connections', { userId: other.owner })).toBe(1)
    // A bot's request read before its space changed hands, and the only row left that names them.
    await named('mexerica_storage_deletions').insertOne({
      _id: `${owner}-late-d`,
      spaceId: `${other.teamId}-handed`,
      payerUserId: owner,
      reason: 'tarde',
    })
    await eraseDueMexericaData(new Date(now + TEAM_RETENTION_MS + 32 * DAY), entries)
    expect(
      await count('mexerica_storage_deletions', {
        _id: `${owner}-late-d`,
        reason: '',
        payerUserId: { $exists: false },
      }),
    ).toBe(1)
  })

  test('a receipt from before an entry joined the registry gets that eraser once, and no one else is touched', async () => {
    const team = new ObjectId().toHexString()
    const other = new ObjectId().toHexString()
    const user = new ObjectId().toHexString()
    const now = new Date()
    const teamWide = entries.filter((entry) => entry.eraseTeam).map((entry) => entry.collection)

    await named('mexerica_data_erasures').insertMany([
      { _id: `team:${team}`, erasedAt: now },
      { _id: `team:${other}`, erasedAt: now, covered: teamWide },
      { _id: `account:${user}`, erasedAt: now, covered: ['mexerica_transcription_keys'] },
    ])
    await named('mexerica_device_app_cards').insertMany([
      { _id: `${team}-old`, teamId: team, userId: user },
      { _id: `${other}-old`, teamId: other, userId: 'someone' },
    ])
    await named('mexerica_device_app_human_turns').insertOne({ _id: `${user}/old`, userId: user })

    expect((await eraseDueMexericaData(now, entries)).failed).toBe(0)
    expect(await count('mexerica_device_app_cards', { teamId: team })).toBe(0)
    expect(await count('mexerica_device_app_cards', { teamId: other })).toBe(1)
    expect(await count('mexerica_device_app_human_turns', { userId: user })).toBe(0)
    expect(
      (await named('mexerica_data_erasures').findOne({ _id: `team:${team}` }))?.covered,
    ).toEqual(expect.arrayContaining(teamWide))
    // Once covered, a receipt is not swept again by this pass.
    await named('mexerica_device_app_cards').insertOne({ _id: `${team}-new`, teamId: team })
    expect((await eraseDueMexericaData(now, entries)).failed).toBe(0)
    expect(await count('mexerica_device_app_cards', { teamId: team })).toBe(1)
  })

  test("a team bot's reply or wake holds the receipt until a pass finds none; another's never does", async () => {
    const { owner, teamId } = await ownedTeam()
    const mine = `bot${new ObjectId().toHexString()}`
    const foreign = `bot${new ObjectId().toHexString()}`
    const live = `bot${new ObjectId().toHexString()}`
    const pace = (botId: string, by: string) => ({ _id: botId, v: 1, by, recent: [], chats: {} })

    await db()
      .collection('agent_conversations')
      .insertOne({ sessionId: mine, teamId, userId: owner })
    await named('mexerica_whatsapp_numbers').insertMany([
      { _id: mine, retired: true, generation: 1 },
      { _id: foreign, retired: true, generation: 1 },
      { _id: live, teamId: 'elsewhere', ownerId: 'someone', state: 'connected', generation: 0 },
    ])
    await named('mexerica_whatsapp_pace').insertMany([pace(mine, 'late'), pace(live, 'kept')])
    await named('mexerica_whatsapp_wakes').insertOne({ _id: mine, nextWakeAt: null, lease: null })
    expect(await deleteTeam(teamId, owner)).toBe('deleted')
    const due = new Date(Date.now() + TEAM_RETENTION_MS + DAY)

    expect((await eraseDueMexericaData(due, entries)).failed).toBeGreaterThan(0)
    expect(await receipt(`team:${teamId}`)).not.toMatchObject({ erasedAt: expect.anything() })
    expect(await count('mexerica_whatsapp_pace', { _id: mine })).toBe(0)
    expect(await count('mexerica_whatsapp_wakes', { _id: mine })).toBe(0)

    // Another bot's leftover goes with the sweep, but does not hold this team's receipt.
    await named('mexerica_whatsapp_pace').insertOne(pace(foreign, 'other'))
    expect((await eraseDueMexericaData(new Date(due.getTime() + 30 * DAY), entries)).failed).toBe(0)
    expect(await receipt(`team:${teamId}`)).toMatchObject({ erasedAt: expect.any(Date) })
    expect(await count('mexerica_whatsapp_pace', { _id: foreign })).toBe(0)
    // One left after the receipt by a writer that stopped goes on the next pass.
    await named('mexerica_whatsapp_pace').insertOne(pace(mine, 'later'))
    await eraseDueMexericaData(new Date(due.getTime() + 31 * DAY), entries)
    expect(await count('mexerica_whatsapp_pace', { _id: mine })).toBe(0)
    expect(await count('mexerica_whatsapp_pace', { _id: live })).toBe(1)
  })

  test("a person's reason and the fields that find it go in one write", async () => {
    const user = new ObjectId().toHexString()
    const eraseAccount = entries.find(
      (entry) => entry.collection === 'mexerica_storage_deletions',
    )?.eraseAccount
    const write = Object.getOwnPropertyDescriptor(Collection.prototype, 'updateMany')?.value as (
      ...args: never[]
    ) => unknown
    let writes = 0

    await named('mexerica_storage_deletions').insertMany([
      { _id: `${user}-d`, spaceId: 'gone', reason: 'r', payerUserId: user, connectionId: 'c' },
      { _id: `${user}-o`, spaceId: 'gone', reason: 'r', payerUserId: 'someone' },
    ])
    Collection.prototype.updateMany = function (this: Collection, ...args: never[]) {
      if (this.collectionName === 'mexerica_storage_deletions') writes++

      return write.apply(this, args)
    } as never
    try {
      await eraseAccount?.(user)
    } finally {
      Collection.prototype.updateMany = write as never
    }
    expect(writes).toBe(1)
    expect(await named('mexerica_storage_deletions').findOne({ _id: `${user}-d` })).toEqual({
      _id: `${user}-d`,
      spaceId: 'gone',
      reason: '',
      connectionId: 'c',
    })
    expect(await named('mexerica_storage_deletions').findOne({ _id: `${user}-o` })).toMatchObject({
      reason: 'r',
      payerUserId: 'someone',
    })
  })

  test('the sweep never deletes a wake schedule written while it looked', async () => {
    const botId = `bot${new ObjectId().toHexString()}`
    const read = Object.getOwnPropertyDescriptor(Collection.prototype, 'findOne')?.value as (
      ...args: never[]
    ) => Promise<unknown>

    await named('mexerica_whatsapp_numbers').insertOne({ _id: botId, retired: true, generation: 1 })
    await named('mexerica_whatsapp_wakes').insertOne({
      _id: botId,
      nextWakeAt: null,
      lease: null,
      updatedAt: new Date(0),
    })
    Collection.prototype.findOne = async function (this: Collection, ...args: never[]) {
      const found = await read.apply(this, args)

      if (
        this.collectionName === 'mexerica_whatsapp_numbers' &&
        (args[0] as { _id?: unknown } | undefined)?._id === botId
      )
        await named('mexerica_whatsapp_wakes').updateOne(
          { _id: botId },
          { $set: { nextWakeAt: new Date(), updatedAt: new Date() } },
        )

      return found
    } as never
    try {
      await eraseDueMexericaData(new Date(), entries)
    } finally {
      Collection.prototype.findOne = read as never
    }
    expect(await count('mexerica_whatsapp_wakes', { _id: botId })).toBe(1)
    await eraseDueMexericaData(new Date(), entries)
    expect(await count('mexerica_whatsapp_wakes', { _id: botId })).toBe(0)
  })

  test('a failing look at old receipts still lets the sweeps run', async () => {
    const botId = `bot${new ObjectId().toHexString()}`
    const find = Object.getOwnPropertyDescriptor(Collection.prototype, 'find')?.value as (
      ...args: never[]
    ) => unknown

    await named('mexerica_whatsapp_numbers').insertOne({ _id: botId, retired: true, generation: 1 })
    await named('mexerica_whatsapp_pace').insertOne({ _id: botId, v: 1, by: 'late', recent: [] })
    Collection.prototype.find = function (this: Collection, ...args: never[]) {
      if (this.collectionName === 'mexerica_data_erasures' && 'covered' in (args[0] ?? {}))
        throw new Error('receipts unreadable')

      return find.apply(this, args)
    } as never
    const { failed } = await eraseDueMexericaData(new Date(), entries).finally(() => {
      Collection.prototype.find = find as never
    })

    expect(failed).toBe(2)
    expect(await count('mexerica_whatsapp_pace', { _id: botId })).toBe(0)
  })
})
