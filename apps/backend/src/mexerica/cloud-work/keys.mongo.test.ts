// A project's Vault keys on a cloud computer: asked once, given by a device of the person's, taken back.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import {
  devices,
  getVaultItem,
  items as vaultItems,
  listVaultDevices,
  listVaultItems,
  putVaultItem,
  removeVaultDevice,
} from '@/lib/vault'
import { getVaultItemForComputer } from '@/lib/vault-computer'

import { cloudMachines } from '../box-drivers/machines'
import { projects } from '../projects/store'
import { chooseVaultItems, vaultChoices } from '../projects/vault/store'
import { assertOpenOnCloud, ownComputerItem } from '../vault-openings/cloud'
import { vaultOpenings } from '../vault-openings/store'

import { LIMITS, PUBLIC_KEY, cloudBench } from './bench.fixture'
import { startCloudComputer } from './computer'
import { cloudDeviceId } from './device'
import { answerEnding } from './ending-answer'
import { giveKeys, takeBackKeys } from './keys'
import { placeInCloud, wakeCloudComputer } from './place'
import { cloudWorkSpans, openSpanOf } from './spans'
import { sweepCloudWork } from './sweep'

import type { AgentConversation } from '@/lib/agent/db'
import type { KeysGiven } from './keys'

const long = new Date('2026-01-01T00:00:00Z')
const HOLDER = 'session-of-the-laptop'

describe.skipIf(!process.env.TEST_MONGODB_URI)('project keys on a cloud computer', () => {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  const other = new ObjectId().toHexString()
  const projectId = randomUUID()
  let bench = cloudBench()
  let owner = { workId: '', teamId, userId }
  let laptop = ''
  let loja = ''
  let banco = ''

  const who = { userId, teamId, sessionId: HOLDER }
  const row = async () => (await bench.machines.findByWork(owner.workId))!
  const wake = () =>
    wakeCloudComputer(
      { userId, deviceId: cloudDeviceId(owner), cloudWork: owner },
      bench.deps,
      bench.now(),
    )
  const card = async () =>
    (await agentConversations().findOne({ sessionId: owner.workId }))?.inputRequests?.find(
      ({ status }) => status === 'open',
    )
  const given = async (over: Partial<KeysGiven> = {}): Promise<KeysGiven> => {
    const ask = (await card())!.cloudKeys!

    return {
      cloudMachineId: ask.cloudMachineId,
      askedAt: ask.askedAt,
      publicKey: ask.publicKey,
      items: ask.items.map(({ id, updatedAt }) => ({ id, updatedAt, wrapped: 'd3JhcA==' })),
      ...over,
    }
  }
  const code = (asked: Promise<unknown>) =>
    asked.then(
      () => 'done',
      (error: { code?: string }) => error.code,
    )
  const reader = () => devices().findOne({ userId, cloud: true })
  const copies = async () => {
    const found = await reader()

    return found
      ? (await vaultItems().find({ userId, 'keys.deviceId': found._id }).toArray())
          .map(({ name }) => name)
          .toSorted((a, b) => a.localeCompare(b, 'en'))
      : []
  }
  const item = async (name: string) => {
    const _id = randomUUID()

    await vaultItems().insertOne({
      _id,
      userId,
      name,
      ciphertext: 'c2VjcmV0',
      keys: [{ deviceId: laptop, wrapped: 'bGFwdG9w' }],
      createdAt: long,
      updatedAt: long,
    })

    return _id
  }
  const choose = (ids: string[]) => chooseVaultItems({ teamId, projectId, userId }, ids)
  const begin = async (over: Partial<AgentConversation> = {}) => {
    owner = { workId: randomUUID(), teamId, userId }
    const { runtimeId } = await placeInCloud(owner, bench.deps)

    await agentConversations().insertOne({
      sessionId: owner.workId,
      teamId,
      userId,
      runtimeId,
      title: 'Corrigir o pedido',
      firstMessage: '',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      mexericaProjectId: projectId,
      ...over,
    } as AgentConversation)
    const start = await startCloudComputer(owner, bench.deps)

    if ('refused' in start) throw new Error(start.refused)
    expect(await start.done).toBe(true)
  }
  const clear = async () => {
    await cloudMachines().deleteMany({})
    await cloudWorkSpans().deleteMany({})
    await agentDevices().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    await vaultItems().deleteMany({ userId })
    await devices().deleteMany({ userId })
    await vaultChoices().deleteMany({ teamId })
    await vaultOpenings().deleteMany({ teamId })
    await projects().deleteMany({ teamId })
    await teams().deleteMany({ _id: new ObjectId(teamId) })
  }

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(async () => {
    await clear()
    bench = cloudBench()
    bench.limits.set(teamId, LIMITS)
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Loja',
      members: [userId, other].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR',
        joinedAt: long,
      })),
    } as never)
    await projects().insertOne({
      _id: projectId,
      teamId,
      name: 'Loja Aurora',
      folder: 'loja-aurora',
      repos: [],
      instructions: '',
      visibility: 'team',
      memberIds: [],
      createdBy: userId,
      revision: 1,
      createdAt: long,
      updatedAt: long,
    })
    laptop = randomUUID()
    await devices().insertOne({
      _id: laptop,
      userId,
      name: 'Notebook',
      publicKey: 'bGFwdG9w',
      state: 'enrolled',
      createdAt: long,
      enrolledAt: long,
      sessionId: HOLDER,
    } as never)
    loja = await item('LOJA_API_KEY')
    banco = await item('BANCO')
    await choose([loja])
  })
  afterAll(async () => {
    await clear()
    await closeDb()
  })

  test('the work waits, the computer sleeps, and a yes starts it again', async () => {
    await begin()
    expect(await wake()).toBe(true)
    expect(await wake()).toBe(true)
    const asked = await card()

    expect(asked?.cloudKeys).toMatchObject({
      publicKey: PUBLIC_KEY,
      projectName: 'Loja Aurora',
      taskTitle: 'Corrigir o pedido',
      items: [{ id: loja, name: 'LOJA_API_KEY' }],
    })
    expect(
      (await agentConversations().findOne({ sessionId: owner.workId }))?.inputRequests,
    ).toHaveLength(1)
    expect(await copies()).toEqual([])
    // The waiting message alone does not keep it on, nor start it.
    bench.working.add(cloudDeviceId(owner))
    bench.pass(11)
    await sweepCloudWork(bench.deps)
    expect(await openSpanOf((await row())._id)).toBeNull()
    expect(await wake()).toBe(true)
    expect(await openSpanOf((await row())._id)).toBeNull()

    await giveKeys(who, await given(), bench.deps)
    expect(await copies()).toEqual(['LOJA_API_KEY'])
    expect(await card()).toBeUndefined()
    expect(await wake()).toBe(true)
    expect(await openSpanOf((await row())._id)).not.toBeNull()
    await bench.deps.wait(20)
    // On, with its keys: what waits goes.
    for (let tries = 0; tries < 50 && (await wake()); tries += 1) await bench.deps.wait(5)
    expect(await wake()).toBe(false)
  })

  test('going on without them writes nothing in the Vault, and is not asked again', async () => {
    await begin()
    await wake()
    const request = (await card())!

    await answerEnding(
      { sessionId: owner.workId, userId },
      request,
      { choices: [request.options![0]!] },
      userId,
      bench.deps,
    )
    expect(await wake()).toBe(false)
    expect(await card()).toBeUndefined()
    expect(await reader()).toBeNull()
  })

  test.each(['no key turned on', 'no project', 'someone else wrote', 'it can make no key'])(
    '%s: it starts at once and asks nothing',
    async (why) => {
      if (why.startsWith('no key')) await choose([])
      await begin(why === 'no project' ? { mexericaProjectId: undefined } : {})
      if (why.startsWith('someone')) bench.others.add(owner.workId)
      if (why.startsWith('it can')) bench.keyless.add('all')
      expect(await wake()).toBe(false)
      expect(await card()).toBeUndefined()
      expect((await row()).keys).toBeUndefined()
    },
  )

  const refusals: [string, () => Promise<unknown>][] = [
    [
      'another public key',
      async () => giveKeys(who, await given({ publicKey: 'b3V0cmE=' }), bench.deps),
    ],
    [
      'an item more',
      async () => {
        const mine = await given()

        return giveKeys(
          who,
          {
            ...mine,
            items: [...mine.items, { id: banco, updatedAt: long.toISOString(), wrapped: 'eA==' }],
          },
          bench.deps,
        )
      },
    ],
    [
      'another item',
      async () => {
        const mine = await given()

        return giveKeys(
          who,
          { ...mine, items: mine.items.map((one) => ({ ...one, id: banco })) },
          bench.deps,
        )
      },
    ],
    [
      'an earlier asking',
      async () => giveKeys(who, await given({ askedAt: long.toISOString() }), bench.deps),
    ],
    [
      'an asking a day old',
      async () => {
        const mine = await given()

        bench.pass(25 * 60)

        return giveKeys(who, mine, bench.deps)
      },
    ],
    [
      'an item saved again meanwhile',
      async () => {
        const mine = await given()

        await vaultItems().updateOne({ _id: loja }, { $set: { updatedAt: new Date() } })

        return giveKeys(who, mine, bench.deps)
      },
    ],
    [
      'a key turned off meanwhile',
      async () => {
        const mine = await given()

        await choose([])

        return giveKeys(who, mine, bench.deps)
      },
    ],
    [
      'a computer on its way out',
      async () => {
        const mine = await given()

        await cloudMachines().updateOne(
          { _id: mine.cloudMachineId },
          { $set: { endingAt: new Date() } },
        )

        return giveKeys(who, mine, bench.deps)
      },
    ],
    [
      'a person who left the team',
      async () => {
        const mine = await given()

        bench.outside.add(userId)

        return giveKeys(who, mine, bench.deps)
      },
    ],
    [
      'a person who no longer sees the project',
      async () => {
        const mine = await given()

        await projects().updateOne(
          { _id: projectId },
          { $set: { visibility: 'private', createdBy: other } },
        )

        return giveKeys(who, mine, bench.deps)
      },
    ],
    [
      'a session with no device in the Vault',
      async () => giveKeys({ ...who, sessionId: 'browser' }, await given(), bench.deps),
    ],
    [
      'a colleague with a Vault of their own',
      async () => {
        await devices().insertOne({
          _id: randomUUID(),
          userId: other,
          name: 'Dele',
          publicKey: 'ZGVsZQ==',
          state: 'enrolled',
          createdAt: long,
          sessionId: 'theirs',
        } as never)
        try {
          return await giveKeys(
            { userId: other, teamId, sessionId: 'theirs' },
            await given(),
            bench.deps,
          )
        } finally {
          await devices().deleteMany({ userId: other })
        }
      },
    ],
  ]

  test.each(refusals)('%s is refused, and nothing is written', async (_what, attempt) => {
    await begin()
    await wake()
    expect(await code(attempt())).toMatch(/cloud_keys_changed|vault_password_holder_required/)
    expect(await reader()).toBeNull()
    expect(await vaultItems().countDocuments({ userId, 'keys.1': { $exists: true } })).toBe(0)
  })

  test('two yeses at once write one set of copies', async () => {
    await begin()
    await wake()
    const mine = await given()
    const said = await Promise.all([1, 2, 3].map(() => code(giveKeys(who, mine, bench.deps))))

    expect(said.filter((one) => one === 'done')).toHaveLength(1)
    expect(await devices().countDocuments({ userId, cloud: true })).toBe(1)
    expect((await vaultItems().findOne({ _id: loja }))?.keys).toHaveLength(2)
  })

  test.each(['one less', 'one twice'])('of two keys, %s is refused', async (how) => {
    await choose([loja, banco])
    await begin()
    await wake()
    const mine = await given()
    const [first] = mine.items

    expect(mine.items).toHaveLength(2)
    const items = how === 'one less' ? [first!] : [...mine.items, first!]

    expect(await code(giveKeys(who, { ...mine, items }, bench.deps))).toBe('cloud_keys_changed')
    expect(await reader()).toBeNull()
  })

  const departures: [string, () => Promise<unknown>][] = [
    ['the key is turned off', () => choose([])],
    ['its person leaves the team', async () => bench.outside.add(userId)],
    [
      'its person no longer sees the project',
      () =>
        projects().updateOne(
          { _id: projectId },
          { $set: { visibility: 'private', createdBy: other } },
        ),
    ],
    [
      'the device that gave them leaves the Vault',
      async () => {
        const second = randomUUID()

        await devices().insertOne({
          _id: second,
          userId,
          name: 'Celular',
          publicKey: 'Y2Vs',
          state: 'enrolled',
          createdAt: long,
        } as never)
        await vaultItems().updateMany(
          { userId },
          { $push: { keys: { deviceId: second, wrapped: 'Y2Vs' } } },
        )
        await removeVaultDevice(userId, laptop)
      },
    ],
  ]

  test.each(departures)('%s: the copies go', async (_what, leave) => {
    await begin()
    await wake()
    await giveKeys(who, await given(), bench.deps)
    await takeBackKeys({ userId }, bench.deps)
    expect(await copies()).toEqual(['LOJA_API_KEY'])
    await leave()
    await takeBackKeys({ userId }, bench.deps)
    expect(await copies()).toEqual([])
  })

  test('the apps never see that reader; sharing anew keeps it, a new value does not', async () => {
    await begin()
    await wake()
    await giveKeys(who, await given(), bench.deps)
    expect((await listVaultDevices(userId)).map(({ id }) => id)).toEqual([laptop])
    expect((await listVaultItems(userId)).every(({ deviceIds }) => deviceIds.length === 1)).toBe(
      true,
    )
    const seen = await getVaultItem(userId, 'LOJA_API_KEY')

    expect(seen.keys).toHaveLength(1)
    const same = await putVaultItem(
      userId,
      'LOJA_API_KEY',
      seen.ciphertext,
      seen.keys,
      seen.updatedAt,
    )

    expect(same.keys).toHaveLength(1)
    expect(await copies()).toEqual(['LOJA_API_KEY'])
    await putVaultItem(userId, 'LOJA_API_KEY', 'bm92bw==', seen.keys, same.updatedAt)
    expect(await copies()).toEqual([])
  })

  test('the copy leaves the server only for an item a turn has open', async () => {
    await begin()
    await wake()
    await giveKeys(who, await given(), bench.deps)
    const device = { userId, deviceId: cloudDeviceId(owner), cloudWork: owner }
    const read = () => code(assertOpenOnCloud(device, userId, 'LOJA_API_KEY'))
    const opening = {
      _id: randomUUID(),
      teamId,
      sessionId: owner.workId,
      turnKey: 't1',
      userId,
      computer: { userId, deviceId: device.deviceId },
      itemId: loja,
      alone: true,
      openedAt: new Date(),
      checkedAt: new Date(),
      renewedAt: new Date(),
    }

    expect(await read()).toBe('not_found')
    // A person's own app reads for their computers, which this is not.
    expect(await code(ownComputerItem(userId, device, 'LOJA_API_KEY'))).toBe('not_found')
    await agentConversations().updateOne(
      { sessionId: owner.workId },
      {
        $set: {
          'claudeCodePreviewContext.activeTurnKey': 't1',
          mexericaChromeAsks: [{ turnKey: 't1', at: new Date() }],
        } as never,
      },
    )
    await vaultOpenings().insertOne(opening)
    expect(await read()).toBe('done')
    expect((await getVaultItemForComputer(userId, device, 'LOJA_API_KEY')).item.keys).toHaveLength(
      1,
    )
    await choose([banco])
    expect(await read()).toBe('not_found')
    await choose([loja])
    await agentConversations().updateOne(
      { sessionId: owner.workId },
      { $set: { 'claudeCodePreviewContext.activeTurnKey': 't2' } },
    )
    expect(await read()).toBe('not_found')
  })
})
