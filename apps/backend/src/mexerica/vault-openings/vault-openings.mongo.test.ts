// The server's side with the Desktop's own code for the computer: real files, real rows.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'

import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { devices, items as vaultItems } from '@/lib/vault'

import { joinAgentWriting } from '../chrome-extension/agent-wrote'
import { clearOrReleaseHandoffTurn, clearConversationHandedOffTurn } from '../handoff-turn-fence'
import { VAULT_ENTRIES_TEAM_DATA } from '../team-data/vault-entries-data'

import { vaultOpenings } from './store'
import { sweepVaultOpenings } from './sweep'
import {
  beforeVaultSteer,
  beforeVaultTurn,
  endVaultTurn,
  openForTurn,
  reachableComputers,
} from './turn'

import type { OpeningHost } from './close'

// Named at run time: the Desktop is checked with its own settings, not the server's.
const DESKTOP = new URL(
  '../../../../desktop/electron/main/local-runtime/vault-requests.ts',
  import.meta.url,
).pathname
const { vaultRequest } = (await import(DESKTOP)) as {
  vaultRequest: (instances: object, method: string, body: object, userId: string) => unknown
}

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bruno = new ObjectId().toHexString()
const mac = { userId: ana, deviceId: 'mac-da-ana' }
const ref = { owner: ana, item: 'LOJA' }
const value = ['Pq7', 'Xw3Kd9', 'Tn5Vb2Rm'].join('')
const MINUTE = 60_000

type Reach = Awaited<ReturnType<OpeningHost['state']>>

/** The Desktop's request handler, behind a link that can drop. */
function desktop() {
  const link = { state: 'ready' as Reach, read: async () => value }
  const instances = { deps: { vault: { read: () => link.read(), list: async () => ({}) } } }
  const ask = async (method: 'vaultGet' | 'vaultRenew' | 'vaultClose', body: object) =>
    (await vaultRequest(instances, method, body, ana)) as {
      path: string
      openings: string[]
    }
  const host: OpeningHost = {
    state: async () => link.state,
    close: async ({ _id }) => {
      if (link.state !== 'ready') throw new Error('no answer')
      await ask('vaultClose', { openings: [_id] })
    },
    renew: async ({ _id }) => (await ask('vaultRenew', { openings: [_id] })).openings.includes(_id),
  }
  const get = async (opening?: string) => (await ask('vaultGet', { vault: ref, opening })).path

  return { link, host, get }
}

const ask = (turnKey: string, others = false) => ({
  turnKey,
  at: new Date(),
  ...(others ? { others: true as const } : {}),
})

async function talk(over: Record<string, unknown> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId: ana,
    claudeCodePreviewContext: { activeTurnKey: 't1' },
    mexericaChromeAsks: [ask('t1')],
    ...over,
  } as never)

  return sessionId
}

async function nextTurn(sessionId: string, turnKey: string, others: boolean) {
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: { 'claudeCodePreviewContext.activeTurnKey': turnKey },
      $push: { mexericaChromeAsks: ask(turnKey, others) },
    },
  )
}

const turnOf = (sessionId: string) => ({ userId: ana, teamId, sessionId })
const open = (sessionId: string, pc: ReturnType<typeof desktop>) =>
  openForTurn(turnOf(sessionId), mac, ref, pc.get, pc.host)
const members = (ids: string[]) =>
  teams().updateOne(
    { _id: new ObjectId(teamId) },
    {
      $set: {
        members: ids.map((id) => ({
          userId: new ObjectId(id),
          role: 'EDITOR' as const,
          joinedAt: new Date(0),
        })),
      },
    },
    { upsert: true },
  )
const rows = (sessionId: string) => vaultOpenings().find({ sessionId }).toArray()
const noPause = async () => {}
const said = { version: 1 as const, sentAt: new Date(0).toISOString() }
const fromUser = (id: string) => ({
  ...said,
  source: 'nuphos' as const,
  sender: { type: 'user' as const, id, displayName: 'x' },
})
const fromChat = {
  ...said,
  source: 'agent.resource' as const,
  sender: { type: 'system' as const, id: 'channel:chat', displayName: 'x' },
}

describe.skipIf(!database)('Vault • what a turn opens goes with it', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })
  beforeEach(async () => {
    setSystemTime()
    await Promise.all([
      vaultOpenings().deleteMany({}),
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: ana }),
      vaultItems().deleteMany({ userId: { $in: [ana, bruno] } }),
      devices().deleteMany({ userId: { $in: [ana, bruno] } }),
    ])
    await members([ana, bruno])
    await devices().insertOne({
      _id: 'mac-key',
      userId: ana,
      state: 'enrolled',
      computer: mac,
    } as never)
    await vaultItems().insertOne({
      _id: 'item-loja',
      userId: ana,
      name: 'LOJA',
      ciphertext: 'x',
      keys: [{ deviceId: 'mac-key', wrapped: 'x' }],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  })
  afterAll(async () => {
    setSystemTime()
    await closeDb()
  })

  test('a turn that ends takes its own file and no other', async () => {
    const pc = desktop()
    const [one, two] = [await talk(), await talk()]
    const [first, second] = [await open(one, pc), await open(two, pc)]

    expect(existsSync(first)).toBe(true)
    const [row] = await rows(one)

    expect(JSON.stringify(row)).not.toContain('LOJA')
    expect(JSON.stringify(row)).not.toContain(value)
    await endVaultTurn(one, 't1', pc.host)
    expect(existsSync(first)).toBe(false)
    expect(await rows(one)).toEqual([])
    expect(existsSync(second)).toBe(true)
    await endVaultTurn(two, 't1', pc.host)
  })

  test('the next request of someone else never finds the key, 20 of 20', async () => {
    for (let round = 0; round < 20; round++) {
      const pc = desktop()
      const sessionId = await talk()
      const path = await open(sessionId, pc)

      // The turn's own end did not reach the computer.
      pc.link.state = 'offline'
      await endVaultTurn(sessionId, 't1', pc.host)
      expect(existsSync(path)).toBe(true)
      pc.link.state = 'ready'
      await nextTurn(sessionId, 't2', true)
      await beforeVaultTurn(turnOf(sessionId), round % 2 ? mac : undefined, pc.host, noPause)
      expect(existsSync(path)).toBe(false)
      expect(await rows(sessionId)).toEqual([])
    }
  })

  test('a computer that does not confirm stops a turn of someone else, however long it takes', async () => {
    const pc = desktop()
    const sessionId = await talk()

    await open(sessionId, pc)
    pc.link.state = 'offline'
    await endVaultTurn(sessionId, 't1', pc.host)
    await nextTurn(sessionId, 't2', true)
    const start = () =>
      beforeVaultTurn({ ...turnOf(sessionId), locale: 'pt-BR' }, mac, pc.host, noPause)

    await expect(start()).rejects.toMatchObject({ code: 'vault_key_still_open' })
    await expect(start()).rejects.toThrow('Cofre')
    setSystemTime(new Date(Date.now() + 60 * MINUTE))
    await expect(start()).rejects.toMatchObject({ code: 'vault_key_still_open' })
    // The Agent runs elsewhere: it goes on, without that computer.
    await beforeVaultTurn(turnOf(sessionId), undefined, pc.host, noPause)
    const computers = [{ deviceId: 'mac-da-ana' }, { deviceId: 'outro' }]

    expect(await reachableComputers(turnOf(sessionId), computers, pc.host)).toEqual([
      { deviceId: 'outro' },
    ])
    // Nor through a Task it opens.
    const child = await talk({ parentSessionId: sessionId, mexericaChromeAsks: [ask('t1', true)] })

    expect(await reachableComputers(turnOf(child), computers, pc.host)).toEqual([
      { deviceId: 'outro' },
    ])
    await expect(beforeVaultTurn(turnOf(child), mac, pc.host, noPause)).rejects.toMatchObject({
      code: 'vault_key_still_open',
    })
    // Another conversation is not held up by it.
    expect(await reachableComputers(turnOf(await talk()), computers, pc.host)).toEqual(computers)
    pc.link.state = 'ready'
    expect(await reachableComputers(turnOf(sessionId), computers, pc.host)).toEqual(computers)
    expect(await rows(sessionId)).toEqual([])
  })

  test('the same person goes on while their computer is away, and the key is asked back later', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)

    pc.link.state = 'offline'
    await endVaultTurn(sessionId, 't1', pc.host)
    await nextTurn(sessionId, 't2', false)
    await beforeVaultTurn(turnOf(sessionId), mac, pc.host, noPause)
    pc.link.state = 'ready'
    setSystemTime(new Date(Date.now() + 3 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('a turn nobody recorded is someone else', async () => {
    const pc = desktop()
    const sessionId = await talk({ mexericaChromeAsks: [] })

    await open(sessionId, pc)
    pc.link.state = 'offline'
    await endVaultTurn(sessionId, 't1', pc.host)
    await nextTurn(sessionId, 't2', false)
    await expect(beforeVaultTurn(turnOf(sessionId), mac, pc.host, noPause)).rejects.toMatchObject({
      code: 'vault_key_still_open',
    })
  })

  test('long work in the same turn keeps the key past 10 minutes, also across servers', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)

    for (let round = 1; round <= 15; round++) {
      setSystemTime(new Date(Date.now() + 2 * MINUTE))
      if (round === 8)
        await clearConversationPreviewTurn(sessionId, teamId, 't1', { preserveHandoff: true })
      await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
      expect(existsSync(path)).toBe(true)
    }
    // The server that took it over says it ended.
    await clearConversationHandedOffTurn(sessionId, teamId, 't1')
    await endVaultTurn(sessionId, 't1', pc.host)
    expect(existsSync(path)).toBe(false)
  })

  test('the end of a turn another server took over asks for its items back', async () => {
    const pc = desktop()
    const sessionId = await talk()

    await open(sessionId, pc)
    await clearConversationPreviewTurn(sessionId, teamId, 't1', { preserveHandoff: true })
    expect((await rows(sessionId))[0]?.closing).toBeUndefined()
    await clearOrReleaseHandoffTurn(sessionId, teamId, 't1', undefined, {
      clearConversationHandedOffTurn,
      releaseConversationHandoffAdoption: async () => {},
    })
    // No computer answers in this test's server: it stays marked until one does.
    expect((await rows(sessionId))[0]?.closing).toBe(true)
  })

  test('a turn that died without a word is not renewed', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)

    for (let round = 0; round < 6; round++) {
      setSystemTime(new Date(Date.now() + 2 * MINUTE))
      await sweepVaultOpenings(new Date(), pc.host, async () => 'unknown')
    }
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('a server that died: once the Agent says it is idle, the key goes', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)

    setSystemTime(new Date(Date.now() + 3 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'no')
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('a computer that slept past the time has nothing left, and says so', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)

    pc.link.state = 'offline'
    setSystemTime(new Date(Date.now() + 11 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    expect(await rows(sessionId)).toHaveLength(1)
    pc.link.state = 'ready'
    setSystemTime(new Date(Date.now() + 3 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('someone else who writes in the same turn takes the key away first', async () => {
    const pc = desktop()
    const chat = await talk()
    const sessionId = await talk({
      mexericaChromeAsks: [{ ...ask('t1'), chats: [{ id: chat, from: 0 }] }],
    })
    const post = (id: string, index: number) =>
      agentMessages().insertOne({
        sessionId: chat,
        userId: ana,
        index,
        messageId: randomUUID(),
        role: 'user',
        parts: [],
        metadata: {
          version: 1,
          source: 'nuphos',
          sender: { type: 'user', id, displayName: 'x' },
          sentAt: new Date().toISOString(),
        },
        createdAt: new Date(),
      } as never)
    const conversation = { sessionId, userId: ana }

    await post(ana, 0)
    const path = await open(sessionId, pc)

    expect((await rows(sessionId))[0]?.alone).toBe(true)
    await beforeVaultSteer(conversation, fromChat, pc.host)
    await beforeVaultSteer(conversation, fromUser(ana), pc.host)
    expect(existsSync(path)).toBe(true)
    await post(bruno, 1)
    pc.link.state = 'offline'
    await expect(beforeVaultSteer(conversation, fromChat, pc.host)).rejects.toMatchObject({
      code: 'runtime_steering_unavailable',
    })
    pc.link.state = 'ready'
    await beforeVaultSteer(conversation, fromChat, pc.host)
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('what an Agent writes with the access of the person closes what was open', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)
    const conversation = await agentConversations().findOne({ sessionId })
    const metadata = { ...fromUser(ana), agentWritten: true as const }

    await joinAgentWriting(
      sessionId,
      conversation!.claudeCodePreviewContext!.activeTurnKey,
      metadata,
    )
    await beforeVaultSteer({ sessionId, userId: ana }, metadata, pc.host)
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('the renewal asks the rule again', async () => {
    const pc = desktop()
    const joined = await talk()
    const removed = await talk()
    const [one, two] = [await open(joined, pc), await open(removed, pc)]

    await agentConversations().updateOne(
      { sessionId: joined },
      { $set: { 'mexericaChromeAsks.0.others': true } },
    )
    setSystemTime(new Date(Date.now() + 3 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    expect([existsSync(one), existsSync(two)]).toEqual([false, true])
    await vaultItems().deleteMany({ userId: ana })
    setSystemTime(new Date(Date.now() + 3 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    expect(existsSync(two)).toBe(false)
  })

  test.each([
    [
      'its owner stops sharing it with the computer',
      () => vaultItems().updateOne({ _id: 'item-loja' }, { $set: { keys: [] } }),
    ],
    [
      'the computer leaves the Vault',
      () => devices().updateOne({ _id: 'mac-key' }, { $set: { state: 'pending' } } as never),
    ],
    ['its owner leaves the team', () => members([bruno])],
  ])('%s: it is not renewed, and goes', async (_, change) => {
    const pc = desktop()
    const sessionId = await talk()
    const path = await open(sessionId, pc)
    const sweep = async () => {
      setSystemTime(new Date(Date.now() + 2 * MINUTE))
      await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    }

    await sweep()
    expect(existsSync(path)).toBe(true)
    await change()
    await sweep()
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test.each([
    ['a colleague who shared it with the computer', ana],
    ['whoever asked for it', bruno],
  ])('%s leaves the team: it goes', async (_, stays) => {
    const pc = desktop()
    const sessionId = await talk()

    await vaultItems().insertOne({
      _id: 'item-dele',
      userId: bruno,
      name: 'DELE',
      ciphertext: 'x',
      keys: [{ deviceId: 'bruno-key', wrapped: 'x' }],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    await devices().insertOne({
      _id: 'bruno-key',
      userId: bruno,
      state: 'enrolled',
      computer: mac,
    } as never)
    const theirs = { owner: bruno, item: 'DELE' }
    const path = await openForTurn(turnOf(sessionId), mac, theirs, pc.get, pc.host)
    const sweep = async () => {
      setSystemTime(new Date(Date.now() + 2 * MINUTE))
      await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    }

    await sweep()
    expect(existsSync(path)).toBe(true)
    await members([stays])
    await sweep()
    expect(existsSync(path)).toBe(false)
  })

  test('a server that lost the turn to another one does not take its key', async () => {
    const pc = desktop()
    const sessionId = await talk()
    const carriedOn = (by: string) =>
      clearOrReleaseHandoffTurn(sessionId, teamId, 't1', by, {
        clearConversationHandedOffTurn,
        releaseConversationHandoffAdoption: async () => {},
      })

    await open(sessionId, pc)
    await clearConversationPreviewTurn(sessionId, teamId, 't1', { preserveHandoff: true })
    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'claudeCodePreviewContext.handoffAdoptionId': 'new' } },
    )
    await carriedOn('old')
    expect((await rows(sessionId))[0]?.closing).toBeUndefined()
    await carriedOn('new')
    expect((await rows(sessionId))[0]?.closing).toBe(true)
  })

  test('a turn that ends once the file is written, before the answer is back, gets no path', async () => {
    const pc = desktop()
    const sessionId = await talk()
    let path = ''

    await expect(
      openForTurn(
        turnOf(sessionId),
        mac,
        ref,
        async (opening) => {
          path = await pc.get(opening)
          await clearConversationPreviewTurn(sessionId, teamId, 't1')

          return path
        },
        pc.host,
      ),
    ).rejects.toMatchObject({ code: 'vault_opening_over' })
    expect(path).not.toBe('')
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('an answer that comes after the end leaves no file', async () => {
    const pc = desktop()
    const sessionId = await talk()
    let answer = (_: string) => {}
    let reading = () => {}
    const started = new Promise<void>((resolve) => {
      reading = resolve
    })

    pc.link.read = () =>
      new Promise((resolve) => {
        answer = resolve
        reading()
      })
    const path = { given: '' }
    const asked = open(sessionId, pc).then((given) => {
      path.given = given
    })

    await started
    await clearConversationPreviewTurn(sessionId, teamId, 't1')
    await endVaultTurn(sessionId, 't1', pc.host)
    answer(value)
    await expect(asked).rejects.toThrow('is over')
    expect(path.given).toBe('')
    expect(await rows(sessionId)).toEqual([])
  })

  test('a second check that refuses takes the file back at once', async () => {
    const pc = desktop()
    const sessionId = await talk()
    let path = ''

    await expect(
      openForTurn(
        turnOf(sessionId),
        mac,
        ref,
        async (opening) => {
          path = await pc.get(opening)
          throw new Error('refused')
        },
        pc.host,
      ),
    ).rejects.toThrow('refused')
    expect(path).not.toBe('')
    expect(existsSync(path)).toBe(false)
    expect(await rows(sessionId)).toEqual([])
  })

  test('an app from before openings works as it did, and holds nobody up', async () => {
    const pc = desktop()
    const sessionId = await talk()

    pc.link.state = 'old'
    const path = await open(sessionId, pc)

    expect(existsSync(path)).toBe(true)
    expect(await rows(sessionId)).toEqual([])
    // Opened by a newer app, then the computer went back to an older one.
    pc.link.state = 'ready'
    await open(sessionId, pc)
    pc.link.state = 'old'
    await nextTurn(sessionId, 't2', true)
    await beforeVaultTurn(turnOf(sessionId), mac, pc.host, noPause)
    expect(await rows(sessionId)).toEqual([])
  })

  test('the row goes with the conversation, the account and the team', async () => {
    const pc = desktop()
    const data = VAULT_ENTRIES_TEAM_DATA.find(
      ({ collection }) => collection === 'mexerica_vault_openings',
    )
    const sessionId = await talk()
    const again = async () => {
      await open(sessionId, pc)
      expect(await rows(sessionId)).toHaveLength(1)
    }

    await again()
    await data?.eraseTeam?.(teamId)
    expect(await rows(sessionId)).toEqual([])
    await again()
    await data?.eraseAccount?.(ana)
    expect(await rows(sessionId)).toEqual([])
    await again()
    pc.link.state = 'offline'
    await agentConversations().deleteOne({ sessionId })
    setSystemTime(new Date(Date.now() + 3 * MINUTE))
    await sweepVaultOpenings(new Date(), pc.host, async () => 'yes')
    expect(await rows(sessionId)).toEqual([])
  })
})
