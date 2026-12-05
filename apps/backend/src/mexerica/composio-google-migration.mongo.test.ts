// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server (a replica set).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { composioToolProvider } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'

import { catalogConnectionKey, createCatalogActions } from './composio-actions'
import { namedViews } from './composio-connection-routes'
import { composioConnections } from './composio-connections'
import { forgetCanonicalIds } from './composio-id-case'
import {
  closeMigratedChoice,
  closingMigratedStore,
  forgetMigratedConnection,
  migrateGooglePersonal,
} from './composio-google-migration'
import { managedConnections } from './connection-policy-routes'
import { mongoConnectionPolicyStore } from './connection-policy-store'

import type { CatalogBot } from './composio-actions'
import type { GoogleCatalogFlags } from './composio-google-toolkits'
import type { PersonalCredential } from '@/models'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const store = mongoConnectionPolicyStore
const bot = (botId: string): CatalogBot => ({
  teamId: team,
  ownerUserId: alice,
  botId,
  stillAllowed: () => Promise.resolve(true),
})
const authConfigId = (toolkit: string) => Promise.resolve(`ac_${toolkit}`)
const on = (...flags: (keyof GoogleCatalogFlags)[]): GoogleCatalogFlags => ({
  mexericaComposioCatalog: true,
  ...Object.fromEntries(flags.map((flag) => [flag, true])),
})
const migrate = (flags: GoogleCatalogFlags) =>
  migrateGooglePersonal(team, alice, { flags, authConfigId })

let executed: string[] = []
const accounts = new Map<string, Record<string, unknown>>()
const request = <T>(method: string, path: string): Promise<T> => {
  const account = /^\/connected_accounts\/(.+)$/u.exec(path)?.[1]

  if (method === 'GET' && account) {
    const found = accounts.get(decodeURIComponent(account))

    return found
      ? Promise.resolve(found as T)
      : Promise.reject(new AppError(400, 'composio_request_failed', 'missing'))
  }
  const toolSlug = /^\/tools\/([A-Z0-9_]+)$/u.exec(path)?.[1]

  if (method === 'GET' && toolSlug) {
    return Promise.resolve({
      slug: toolSlug,
      toolkit: {
        slug: toolSlug.startsWith('GMAIL_') ? 'gmail' : toolSlug.split('_')[0]!.toLowerCase(),
      },
      tags: ['destructiveHint'],
    } as T)
  }
  const run = /^\/tools\/execute\/(.+)$/u.exec(path)?.[1]

  if (method === 'POST' && run) {
    executed.push(decodeURIComponent(run))

    return Promise.resolve({ successful: true, data: {}, error: null } as T)
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}

async function credential(
  provider: PersonalCredential['provider'],
  extra: Partial<PersonalCredential> = {},
) {
  const _id = new ObjectId()
  const composioAccountId = `ca_${_id.toHexString()}`
  const toolkit = {
    gmail: 'gmail',
    'google-drive': 'googledrive',
    'google-calendar': 'googlecalendar',
  }[provider as 'gmail']
  const doc = {
    _id,
    userId: alice,
    teamId: team,
    provider,
    providerUserId: `${alice}@example.test`,
    login: 'alice@example.test',
    composioAccountId,
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    createdAt: new Date(Date.now() - 60_000),
    updatedAt: new Date(),
    ...extra,
  } as PersonalCredential

  await personalCredentials().insertOne(doc)
  accounts.set(composioAccountId, {
    status: 'ACTIVE',
    user_id: `${team}:${alice}`,
    toolkit: { slug: toolkit },
    auth_config: { id: `ac_${toolkit}` },
  })

  return doc
}

async function choose(connection: string, botId: string, mode: 'all' | 'none') {
  const pair = { teamId: team, botId, connection }
  const current = await store.read(pair)

  await store.save(pair, { mode, effects: [] }, current?.revision ?? 0, alice)
}

const migratedRow = (id: ObjectId) => composioConnections().findOne({ 'migratedFrom.id': id })

describe.skipIf(!mongoEnabled)('Google services move to the catalog (MEP-99) with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    executed = []
    accounts.clear()
    forgetCanonicalIds()
    await teams().deleteOne({ _id: new ObjectId(team) })
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(alice), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await personalCredentials().deleteMany({ userId: alice })
    await composioConnections().deleteMany({ teamId: team })
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
    await db()
      .collection('mexerica_connection_names')
      .deleteMany({ _id: { $regex: `^personal:${alice}:` } } as never)
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: new ObjectId(team) })
    await personalCredentials().deleteMany({ userId: alice })
    await composioConnections().deleteMany({ teamId: team })
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
    await closeDb()
  })

  test('with every switch off nothing moves and the catalog refuses a Google row', async () => {
    const drive = await credential('google-drive')

    await migrate({ mexericaComposioCatalog: true })
    await migrate({
      mexericaComposioCatalog: false,
      mexericaComposioCatalogGoogledrive: true,
      mexericaComposioCatalogGmail: true,
      mexericaComposioCatalogGooglecalendar: true,
    })
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)

    // A row moved while the switch was on stays out of reach once it is off.
    await migrate(on('mexericaComposioCatalogGoogledrive'))
    const row = (await migratedRow(drive._id))!

    await choose(catalogConnectionKey(row._id), 'bot-a', 'all')
    const off = createCatalogActions({ request, store, migrated: [] })

    await expect(
      off.execute(bot('bot-a'), {
        connection: row._id.toHexString(),
        action: 'GOOGLEDRIVE_LIST_FILES',
        arguments: {},
      }),
    ).rejects.toMatchObject({ status: 403, code: 'connection_policy_denied' })
    expect(await off.granted(bot('bot-a'))).toEqual([])
    expect(executed).toEqual([])
    // Nothing was deleted: the older record and the row both remain.
    expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(1)
    expect(await composioConnections().countDocuments({ _id: row._id })).toBe(1)
  })

  test('a switch on moves the same account once, with its name, number and bot choices', async () => {
    const drive = await credential('google-drive')
    const unverified = await credential('google-drive', {
      login: 'Google account',
      createdAt: new Date(),
    })
    const gmail = await credential('gmail')

    await db()
      .collection('mexerica_connection_names')
      .insertOne({
        _id: `personal:${alice}:google-drive`,
        revision: 1,
        nextNumber: 3,
        entries: [{ id: drive._id.toHexString(), name: 'Trabalho', number: 2, revision: 1 }],
      } as never)
    await choose(`personal:${drive._id.toHexString()}`, 'bot-all', 'all')
    await choose(`personal:${drive._id.toHexString()}`, 'bot-none', 'none')

    const flags = on('mexericaComposioCatalogGoogledrive')

    await Promise.all([migrate(flags), migrate(flags), migrate(flags)])
    await migrate(flags)

    expect(await composioConnections().countDocuments({ teamId: team })).toBe(2)
    expect(await migratedRow(gmail._id)).toBeNull()
    const row = (await migratedRow(drive._id))!

    expect(row).toMatchObject({
      teamId: team,
      userId: alice,
      space: 'personal',
      toolkit: 'googledrive',
      serviceName: 'Google Drive',
      composioUserId: `${team}:${alice}`,
      composioAccountId: drive.composioAccountId,
      authConfigId: 'ac_googledrive',
      identity: 'alice@example.test',
      status: 'active',
      membership: 0,
      migratedFrom: { kind: 'personal', id: drive._id },
      migratedName: { name: 'Trabalho', number: 2 },
    })
    expect((await migratedRow(unverified._id))?.identity).toBeNull()
    // The older record stays: triggers and the profile still read it.
    expect(await personalCredentials().countDocuments({ userId: alice })).toBe(3)

    const key = catalogConnectionKey(row._id)

    expect(await store.read({ teamId: team, botId: 'bot-all', connection: key })).toMatchObject({
      mode: 'all',
    })
    expect(await store.read({ teamId: team, botId: 'bot-none', connection: key })).toMatchObject({
      mode: 'none',
    })
    expect(await store.read({ teamId: team, botId: 'bot-other', connection: key })).toBeNull()

    const [view] = await namedViews(alice, [row], true)

    expect(view).toMatchObject({ name: 'Trabalho', number: 2, displayName: 'Trabalho' })

    // No reconnection: the bot runs the same account through the catalog right away.
    const actions = createCatalogActions({ request, store, migrated: ['googledrive'] })
    const ran = await actions.execute(bot('bot-all'), {
      connection: row._id.toHexString(),
      action: 'GOOGLEDRIVE_DELETE_FILE',
      arguments: {},
    })

    expect(ran.result.successful).toBe(true)
    expect(executed).toEqual(['GOOGLEDRIVE_DELETE_FILE'])
    await expect(
      actions.execute(bot('bot-none'), {
        connection: row._id.toHexString(),
        action: 'GOOGLEDRIVE_LIST_FILES',
        arguments: {},
      }),
    ).rejects.toMatchObject({ status: 403, code: 'connection_policy_denied' })
    await expect(
      actions.execute(bot('bot-other'), {
        connection: row._id.toHexString(),
        action: 'GOOGLEDRIVE_LIST_FILES',
        arguments: {},
      }),
    ).rejects.toMatchObject({ status: 403, code: 'connection_policy_denied' })
  })

  test('Calendar: whole-calendar actions run through the catalog while the older route keeps refusing them', async () => {
    const calendar = await credential('google-calendar')

    await choose(`personal:${calendar._id.toHexString()}`, 'bot-a', 'all')
    await migrate(on('mexericaComposioCatalogGooglecalendar'))
    const row = (await migratedRow(calendar._id))!
    const actions = createCatalogActions({ request, store, migrated: ['googlecalendar'] })
    const whole = [
      'GOOGLECALENDAR_CREATE_CALENDAR',
      'GOOGLECALENDAR_CALENDARS_DELETE',
      'GOOGLECALENDAR_CALENDARS_UPDATE',
      'GOOGLECALENDAR_CALENDAR_LIST_DELETE',
      'GOOGLECALENDAR_ACL_INSERT',
    ]

    for (const action of whole) {
      expect(composioToolProvider(action)).toBeNull()
      await actions.execute(bot('bot-a'), {
        connection: row._id.toHexString(),
        action,
        arguments: {},
      })
    }
    expect(executed).toEqual(whole)
  })

  test('Gmail: permanent delete stays refused on both paths, trash still runs', async () => {
    const gmail = await credential('gmail')

    await choose(`personal:${gmail._id.toHexString()}`, 'bot-a', 'all')
    await migrate(on('mexericaComposioCatalogGmail'))
    const row = (await migratedRow(gmail._id))!
    const actions = createCatalogActions({ request, store, migrated: ['gmail'] })

    for (const action of [
      'GMAIL_DELETE_MESSAGE',
      'GMAIL_DELETE_THREAD',
      'GMAIL_BATCH_DELETE_MESSAGES',
    ]) {
      expect(composioToolProvider(action)).toBeNull()
      await expect(
        actions.execute(bot('bot-a'), { connection: row._id.toHexString(), action, arguments: {} }),
      ).rejects.toMatchObject({ status: 403, code: 'composio_action_not_allowed' })
    }
    await actions.execute(bot('bot-a'), {
      connection: row._id.toHexString(),
      action: 'GMAIL_MOVE_TO_TRASH',
      arguments: {},
    })
    expect(executed).toEqual(['GMAIL_MOVE_TO_TRASH'])
  })

  test('the older routes stay in charge: deleting the record drops its row, closing a choice closes the copy', async () => {
    const drive = await credential('google-drive')

    await choose(`personal:${drive._id.toHexString()}`, 'bot-a', 'all')
    await migrate(on('mexericaComposioCatalogGoogledrive'))
    const row = (await migratedRow(drive._id))!
    const key = catalogConnectionKey(row._id)

    // An app one version behind closes the older choice through the bot screen's store.
    const screen = closingMigratedStore(store)
    const older = {
      teamId: team,
      botId: 'bot-a',
      connection: `personal:${drive._id.toHexString()}`,
    }

    await screen.save(older, { mode: 'none', effects: [] }, 1, alice)
    await closeMigratedChoice(older, alice)
    expect(await store.read({ teamId: team, botId: 'bot-a', connection: key })).toMatchObject({
      mode: 'none',
      revision: 2,
    })

    await forgetMigratedConnection({ _id: drive._id, composioAccountId: 'ca_another' })
    expect(await migratedRow(drive._id)).not.toBeNull()
    await forgetMigratedConnection(drive)
    expect(await migratedRow(drive._id)).toBeNull()
    // Deleted records never move again.
    await personalCredentials().deleteOne({ _id: drive._id })
    await migrate(on('mexericaComposioCatalogGoogledrive'))
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('the bot screen lists the moved row only while its switch is on', async () => {
    const drive = await credential('google-drive')
    const saved = { ...config.byos }

    try {
      Object.assign(config.byos, {
        mexericaComposioCatalog: true,
        mexericaComposioCatalogGoogledrive: true,
        mexericaComposioCatalogGmail: false,
        mexericaComposioCatalogGooglecalendar: false,
      })
      await migrateGooglePersonal(team, alice, { authConfigId })
      const row = (await migratedRow(drive._id))!
      const listed = (await managedConnections(alice, team, 'MEMBER')).map(
        (each) => each.connection,
      )

      expect(listed).toEqual([`personal:${drive._id.toHexString()}`, catalogConnectionKey(row._id)])
      Object.assign(config.byos, { mexericaComposioCatalogGoogledrive: false })
      expect(
        (await managedConnections(alice, team, 'MEMBER')).map((each) => each.connection),
      ).toEqual([`personal:${drive._id.toHexString()}`])
    } finally {
      Object.assign(config.byos, saved)
    }
  })
})
