// Out of a Bot, or moved by an agent, a Task never reaches more, against a real MongoDB. Runs when
// TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  getSessionBypass,
  initializeSessionBypass,
  setSessionBypass,
} from '@/lib/agent/auto-mode/store'
import { agentConversations, setConversationParent } from '@/lib/agent/db'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { closeDb, connectDb, db } from '@/lib/db'
import { runInTokenTeamScope } from '@/lib/identity/token-team-scope'

import { mongoPackStore } from './bot-packs/store'
import { calendlyConnections } from './calendly/store'
import { allBotsOf, mongoConnectionPolicyStore } from './connection-policy-store'
import { heldFields, keepForTasksOf, withinAccess } from './held-access'
import { linearGrants } from './linear/store'
import { accountsOpenTo, keptAccounts } from './official-mcp/kept-accounts'
import { officialMcpConnections } from './official-mcp/store'
import { nestInProject } from './projects/nesting'
import { todoistConnections } from './todoist/store'

import type { AgentCredentialAccess } from '@/lib/agent/db'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const owner = { teamId, userId }
const nothing = noConversationCredentials(userId)
const some = (over: Partial<AgentCredentialAccess>) => ({ ...nothing, ...over })
const everything = some({ allCredentials: true, allDevices: true })
const policies = () => db().collection('mexerica_connection_policies')

async function conversation(over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    ...owner,
    createdAt: new Date(),
    ...over,
  } as never)

  return sessionId
}

const bot = (credentialAccess?: AgentCredentialAccess, over = {}) =>
  conversation({ avatar: '07-ada', ...(credentialAccess ? { credentialAccess } : {}), ...over })
const task = (parentSessionId: string, over = {}) => conversation({ parentSessionId, ...over })
const stored = (sessionId: string) => agentConversations().findOne({ sessionId })
const choose = (botId: string, connection: string, mode: string, effects: string[] = []) =>
  policies().insertOne({ teamId, botId, connection, mode, effects, revision: 1 })
const chosen = async (botId: string) =>
  (await policies().find({ teamId, botId }).sort({ connection: 1 }).toArray()).map((row) => [
    row.connection,
    row.mode,
    row.effects,
  ])
/** One official account of the person, open to these Bots. */
const account = async (...botIds: string[]) =>
  (
    await officialMcpConnections().insertOne({ ...owner, provider: 'helium10', botIds } as never)
  ).insertedId.toHexString()
const accounts = async (id: string) => accountsOpenTo((await credentialSourceOf(id))!)
const titular = (botId: string) => ({ botId, teamId, ownerId: userId })
const packs = async (id: string) => (await mongoPackStore.bot(titular(id))).states
const release = (id: string) => setConversationParent(id, userId, teamId, null)
const refused = expect.objectContaining({ code: 'thread_gains_access' })

describe('what one selection has over another', () => {
  test.each([
    ['nothing in nothing', nothing, nothing, true],
    ['nothing in everything', nothing, everything, true],
    ['everything in nothing', everything, nothing, false],
    ['a part in everything', some({ awsRoleIds: ['a'], deviceIds: ['d'] }), everything, true],
    ['everything in a part', everything, some({ awsRoleIds: ['a'] }), false],
    ['a part in a larger one', some({ awsRoleIds: ['a'] }), some({ awsRoleIds: ['a', 'b'] }), true],
    ['another account', some({ awsRoleIds: ['b'] }), some({ awsRoleIds: ['a'] }), false],
    [
      'a computer in all connections',
      some({ deviceIds: ['d'] }),
      some({ allCredentials: true }),
      false,
    ],
    ['no selection in nothing', undefined, nothing, false],
    ['no selection in everything', undefined, everything, true],
    ['nothing in no selection', nothing, undefined, true],
    ['one team account in no selection', some({ githubInstallationIds: ['1'] }), undefined, true],
    ['an ordinary account in no selection', some({ awsRoleIds: ['a'] }), undefined, false],
    ['a custom server in all connections', some({ mcpServerIds: ['m'] }), everything, false],
    ['its own identity in the team one', nothing, some({ teamIdentity: ['github'] }), false],
    ['the team identity in its own', some({ teamIdentity: ['github'] }), nothing, true],
  ] as const)('%s: %#', (_name, next, held, within) => {
    expect(withinAccess(next as never, held as never)).toBe(within)
  })
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('a Task that leaves its Bot', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    await agentConversations().deleteMany({ teamId })
    await policies().deleteMany({ teamId })
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ userId })
    await policies().deleteMany({ teamId })
    for (const each of [
      keptAccounts(),
      officialMcpConnections(),
      calendlyConnections(),
      todoistConnections(),
      linearGrants(),
      db().collection('mexerica_bot_packs'),
    ])
      await each.deleteMany({ teamId } as never)
    await db().collection('auto_mode_authorizations').deleteMany({ userId })
    await closeDb()
  })

  test.each([
    ['nothing', nothing],
    ['a part', some({ awsRoleIds: ['a'], githubInstallationIds: ['1'] })],
    ['everything', everything],
  ])('keeps what its Bot had: %s', async (_name, access) => {
    const id = await task(await bot(access))

    expect(await release(id)).toBe('ok')
    const left = await stored(id)

    expect(left?.parentSessionId).toBeUndefined()
    expect(left?.credentialAccess).toEqual(access)
  })

  test('loses the wider selection it had before the Bot', async () => {
    const id = await conversation({ credentialAccess: everything })

    await setConversationParent(id, userId, teamId, await bot(nothing))
    await release(id)

    expect((await stored(id))?.credentialAccess).toEqual(nothing)
  })

  test('stores no selection when its Bot stores none', async () => {
    const id = await task(await bot(), { credentialAccess: everything })

    await release(id)

    expect(await stored(id)).not.toHaveProperty('credentialAccess')
  })

  test('takes the selection of the Bot at the top, and its own Tasks follow it', async () => {
    const access = some({ awsRoleIds: ['a'] })
    const middle = await task(await bot(access))
    const below = await task(middle)

    await release(middle)

    expect((await credentialSourceOf(below))?.credentialAccess).toEqual(access)
    await release(below)
    expect((await stored(below))?.credentialAccess).toEqual(access)
  })

  test("has its Bot's connection choices, and only those", async () => {
    const from = await bot(nothing)
    const id = await task(from)

    await choose(from, 'personal:a', 'none')
    await choose(from, 'personal:b', 'selected', ['read'])
    await choose(id, 'personal:a', 'all')
    await choose(id, 'personal:c', 'all')
    await release(id)

    expect(await chosen(id)).toEqual([
      ['personal:a', 'none', []],
      ['personal:b', 'selected', ['read']],
    ])
  })

  test('keeps what its Bot had through the choice for all Bots, and nothing chosen later', async () => {
    const [first, later] = ['composio:first', 'composio:later']
    const forAll = (connection: string) => choose(allBotsOf(userId), connection, 'all')

    await forAll(first)
    const from = await bot(nothing, { madeByOwner: true })
    const id = await task(from)
    const mode = async (botId: string, connection: string) =>
      (await mongoConnectionPolicyStore.read({ teamId, botId, connection }))?.mode

    expect(await mode(from, first)).toBe('all')
    await expect(nestInProject(owner, await task(await bot(nothing)), from)).rejects.toEqual(
      refused,
    )
    expect(await release(id)).toBe('ok')
    await forAll(later)
    expect(await mode(from, later)).toBe('all')
    expect(await mode(id, first)).toBe('all')
    expect(await mode(id, later)).toBeUndefined()
  })

  test("has its Bot's Gmail account", async () => {
    const grant = { ids: ['g1'], activeId: 'g1', revision: 3 }
    const id = await task(await bot(nothing, { mexericaGmailGrant: grant }), {
      mexericaGmailGrant: { ids: ['g2'], activeId: 'g2', revision: 1 },
    })

    await release(id)

    expect((await stored(id))?.mexericaGmailGrant).toEqual(grant)
  })

  test("has its Bot's official accounts, and none connected later", async () => {
    const [from, none] = [await bot(nothing), await bot(nothing)]
    const mine = await account(from)
    const [id, shut] = [await task(from), await task(none)]
    const topic = await conversation({ botTopicOf: from })
    const below = await task(topic)

    for (const each of [id, shut, below]) await release(each)
    await account()

    expect(await accounts(id)).toEqual([mine])
    expect(await accounts(shut)).toEqual([])
    // This topic's Bot is not one its owner may talk to in private, so it opens nothing.
    expect(await accounts(below)).toEqual([])
    expect(await accounts(await conversation())).toBeNull()
  })

  test("has its Bot's packs, and only those", async () => {
    const from = await bot(nothing)
    const id = await task(from)
    const plain = await task(await bot(nothing))

    await mongoPackStore.saveStates(titular(from), { 'mcp:a': 'off' }, new Date())
    for (const each of [id, plain])
      await mongoPackStore.saveStates(titular(each), { 'mcp:b': 'off' }, new Date())
    await release(id)
    await release(plain)

    expect(await packs(id)).toEqual({ 'mcp:a': 'off' })
    expect(await packs(plain)).toEqual({})
  })

  test('released several times at once, it has the same', async () => {
    const from = await bot(nothing)
    const id = await task(from)

    await account()
    for (const connection of ['personal:a', 'personal:b']) await choose(from, connection, 'none')

    expect(await Promise.all([release(id), release(id), release(id)])).toContain('ok')
    expect(await accounts(id)).toEqual([])
    expect(await chosen(id)).toEqual([
      ['personal:a', 'none', []],
      ['personal:b', 'none', []],
    ])
  })

  test('does not find its old Full Access on, nor does it take that of its Bot', async () => {
    const [closed, open] = [await bot(nothing), await bot(nothing)]

    await setSessionBypass(open, userId, true)
    for (const [above, expected] of [
      [closed, false],
      [open, false],
    ] as const) {
      const id = await conversation({ credentialAccess: nothing })

      await initializeSessionBypass(id, userId, above === closed)
      await setConversationParent(id, userId, teamId, above)
      await release(id)
      expect(await getSessionBypass(id, userId)).toBe(expected)
    }
  })

  test('one that hangs from nothing, or a nested Bot, is left as it was', async () => {
    const loose = await conversation()
    const nested = await bot(everything, { parentSessionId: await bot(nothing) })

    await choose(nested, 'personal:a', 'all')
    await release(loose)
    await release(nested)

    expect(await stored(loose)).not.toHaveProperty('credentialAccess')
    expect((await stored(nested))?.credentialAccess).toEqual(everything)
    expect(await chosen(nested)).toEqual([['personal:a', 'all', []]])
  })

  test('the Tasks of a deleted Bot keep its choices and its fields', async () => {
    const access = some({ awsRoleIds: ['a'] })
    const from = await bot(access)
    const id = await task(from)

    await choose(from, 'personal:a', 'none')
    const row = (await credentialSourceOf(from))!

    await keepForTasksOf(row)

    expect(await chosen(id)).toEqual([['personal:a', 'none', []]])
    expect(await heldFields(row)).toMatchObject({ $set: { credentialAccess: access } })
  })

  describe('moved by an agent', () => {
    const move = (id: string, to: string) => nestInProject(owner, id, to)

    test('is refused where it would reach more, and stays where it was', async () => {
      const from = await bot(nothing)
      const id = await task(from)
      const loose = await conversation({ credentialAccess: nothing })

      for (const wider of [await bot(everything), await bot()]) {
        await expect(move(id, wider)).rejects.toEqual(refused)
        await expect(move(loose, wider)).rejects.toEqual(refused)
      }
      expect((await stored(id))?.parentSessionId).toBe(from)
      expect(await stored(loose)).not.toHaveProperty('parentSessionId')
    })

    test('is refused by a wider choice, account or permission mode', async () => {
      const choice = await bot(nothing)
      const account = await bot(nothing, {
        mexericaGmailGrant: { ids: ['g'], activeId: 'g', revision: 1 },
      })
      const mode = await bot(nothing)
      const id = await task(await bot(nothing))

      await choose(choice, 'personal:a', 'all')
      await setSessionBypass(mode, userId, true)
      for (const wider of [choice, account, mode])
        await expect(move(id, wider)).rejects.toEqual(refused)
    })

    test('is refused where a grant kept by the id of the Bot is wider', async () => {
      const make = () => bot(nothing)
      const [from, official, calendly, todoist, linear, unpacked, same] = [
        await make(),
        await make(),
        await make(),
        await make(),
        await make(),
        await make(),
        await make(),
      ]
      const id = await task(from)
      const can = (botId: string, verbs: string[]) => ({
        ...owner,
        account: 'workspace:w',
        botId,
        verbs,
      })

      await account(official)
      await calendlyConnections().insertOne({
        ...owner,
        bots: [
          { botId: from, effects: ['read'] },
          { botId: same, effects: ['read'] },
          { botId: calendly, effects: ['read', 'create'] },
        ],
      } as never)
      await todoistConnections().insertOne({
        ...owner,
        purpose: 'bots',
        bots: [{ botId: todoist, effects: ['read'] }],
      } as never)
      await linearGrants().insertMany([
        can('*', ['read']),
        can(linear, ['read', 'delete']),
      ] as never)
      for (const each of [from, official, calendly, todoist, linear, same])
        await mongoPackStore.saveStates(titular(each), { 'mcp:a': 'off' }, new Date())

      for (const wider of [
        official,
        calendly,
        todoist,
        linear,
        unpacked,
        await conversation({ credentialAccess: nothing }),
      ])
        await expect(move(id, wider)).rejects.toEqual(refused)
      expect(await move(id, same)).toBe('ok')
    })

    test('by an agent, reads what is above it as a turn does', async () => {
      const byToken = (id: string, to: string | null) =>
        runInTokenTeamScope(teamId, () => nestInProject(owner, id, to))
      const teamless = async (credentialAccess: AgentCredentialAccess) => {
        const sessionId = await conversation({ credentialAccess })

        await agentConversations().updateOne({ sessionId }, { $unset: { teamId: '' } })

        return sessionId
      }
      const [narrow, wide] = [await teamless(nothing), await teamless(everything)]
      const id = await task(narrow, { credentialAccess: everything })
      const loose = await conversation({ credentialAccess: nothing })

      await expect(byToken(id, await bot(everything))).rejects.toEqual(refused)
      await expect(byToken(loose, await task(wide))).rejects.toEqual(refused)
      expect(await byToken(id, null)).toBe('ok')
      expect((await stored(id))?.credentialAccess).toEqual(nothing)
      expect(await byToken(await task(wide), await bot(nothing))).toBe('ok')
    })

    test('goes where it reaches the same or less', async () => {
      const from = await bot(everything)

      expect(await move(await task(from), from)).toBe('ok')
      expect(await move(await task(from), await task(from))).toBe('ok')
      expect(await move(await task(from), await bot(nothing))).toBe('ok')
      expect(await move(await bot(nothing), from)).toBe('ok')
    })

    test('cannot take two steps to where one is refused', async () => {
      const id = await task(await bot(nothing))
      const wide = await bot(everything)

      expect(await nestInProject(owner, id, null)).toBe('ok')
      await expect(move(id, wide)).rejects.toEqual(refused)
      const middle = await task(await bot(nothing))

      await release(middle)

      expect(await move(id, middle)).toBe('ok')
      await expect(move(middle, wide)).rejects.toEqual(refused)
    })
  })

  test('the person still moves it under another Bot, whose selection it then uses', async () => {
    const id = await task(await bot(nothing))

    expect(await setConversationParent(id, userId, teamId, await bot(everything))).toBe('ok')
    expect((await credentialSourceOf(id))?.credentialAccess).toEqual(everything)
  })
})
