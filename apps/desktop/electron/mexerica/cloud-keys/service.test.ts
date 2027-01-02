import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { generateDeviceKey, open, seal, unwrap, wrap } from '../../vault/crypto.ts'

import { AUTO_LASTS_MS, AUTO_PER_HOUR, cloudKeysAuto } from './auto.ts'
import { cloudKeys } from './service.ts'

import type { AutoStore } from './auto.ts'

const PROJECT = '6a58e1d3-f6f5-403d-86d7-14f990c0e145'
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SAVED = '2027-01-01T00:00:00.000Z'
const VALUE = 'valor-que-nunca-sai'

let now = Date.parse('2027-01-02T12:00:00Z')
let kept: Awaited<ReturnType<AutoStore['read']>> = {}
let posts: {
  path: string
  body: { publicKey: string; items: { id: string; wrapped: string }[] }
}[] = []
let asked: string[] = []
let userId = 'ana'
let yes = true
const own = generateDeviceKey()
const laptop = { ...own, privateKey: Buffer.from(own.privateKey) }
const cloud = generateDeviceKey()

/** An item as the server holds it, sealed for the laptop. */
const itemKey = Buffer.alloc(32, 9)
const stored = (name: string) => ({
  ciphertext: seal(itemKey, name, Buffer.from(VALUE)),
  keys: [{ deviceId: 'laptop', wrapped: wrap(itemKey, name, laptop.publicKey) }],
  updatedAt: SAVED,
})
const ask = (over: object = {}) => ({
  cloudMachineId: uuid(1),
  askedAt: SAVED,
  publicKey: cloud.publicKey.toString('base64'),
  projectId: PROJECT,
  projectName: 'Loja',
  taskTitle: 'Pedido',
  items: [{ id: uuid(100), name: 'LOJA', updatedAt: SAVED }],
  ...over,
})

const keys = cloudKeys({
  auto: cloudKeysAuto(
    {
      read: async () => structuredClone(kept),
      write: async (_user, next) => {
        kept = structuredClone(next)
      },
    },
    () => now,
  ),
  api: {
    userId: async () => userId,
    asHolder: (act: () => Promise<unknown>) => act(),
  } as never,
  call: (async (_method: string, path: string, body: never) => {
    posts.push({ path, body })
  }) as never,
  confirm: (async (_sender: number, reason: string) => {
    asked.push(reason)
    if (!yes) throw new Error('declined')

    return async () => undefined
  }) as never,
  enrolledKey: async () => ({
    deviceId: 'laptop',
    privateKey: laptop.privateKey,
    state: 'enrolled',
  }),
  item: async (name: string) => stored(name),
})
const give = (value: unknown, byItself = false) => keys.give(1, 'team', value, byItself)

beforeEach(() => {
  now = Date.parse('2027-01-02T12:00:00Z')
  kept = {}
  posts = []
  asked = []
  userId = 'ana'
  yes = true
})

test('a yes wraps each key for that computer alone, and no value leaves', async () => {
  assert.deepEqual(await give(ask()), { given: true })
  assert.equal(asked.length, 1)
  assert.match(asked[0]!, /LOJA/u)
  const [{ path, body }] = posts as [(typeof posts)[0]]

  assert.equal(path, '/teams/team/mexerica-cloud-work/keys')
  const key = unwrap(body.items[0]!.wrapped, 'LOJA', cloud.privateKey)

  assert.equal(open(key, 'LOJA', stored('LOJA').ciphertext).toString(), VALUE)
  assert.throws(() => unwrap(body.items[0]!.wrapped, 'LOJA', laptop.privateKey))
  assert.ok(!JSON.stringify(posts).includes(itemKey.toString('base64')))
  assert.ok(!JSON.stringify(posts).includes(VALUE))
})

test('a no, a changed item or a malformed request sends nothing', async () => {
  yes = false
  await assert.rejects(give(ask()))
  yes = true
  await assert.rejects(
    give(ask({ items: [{ id: uuid(100), name: 'LOJA', updatedAt: '2026-12-01T00:00:00.000Z' }] })),
  )
  for (const bad of [
    null,
    ask({ publicKey: 'curta' }),
    ask({ items: [] }),
    ask({ items: [{ id: uuid(1), name: '../x', updatedAt: SAVED }] }),
    ask({
      items: [
        { id: uuid(1), name: 'LOJA', updatedAt: SAVED },
        { id: uuid(2), name: 'LOJA', updatedAt: SAVED },
      ],
    }),
  ])
    await assert.rejects(give(bad))
  assert.deepEqual(posts, [])
})

test('by itself only once turned on here, and then without asking', async () => {
  assert.deepEqual(await give(ask(), true), { given: false, reason: 'off' })
  await keys.setAuto(1, PROJECT, ['LOJA'])
  assert.equal(asked.length, 1)
  assert.match(asked[0] ?? '', /LOJA/u)
  assert.deepEqual(await give(ask(), true), { given: true })
  assert.equal(asked.length, 1)
  assert.equal(posts.length, 1)
  const shown = await keys.auto(PROJECT)

  assert.deepEqual(shown.names, ['LOJA'])
  assert.deepEqual(shown.releases, [
    { at: new Date(now).toISOString(), projectId: PROJECT, taskTitle: 'Pedido', names: ['LOJA'] },
  ])
  await keys.setAuto(1, PROJECT, null)
  assert.deepEqual(await give(ask({ cloudMachineId: uuid(2) }), true), {
    given: false,
    reason: 'off',
  })
})

test('turning it on takes the same yes as giving a key', async () => {
  yes = false
  await assert.rejects(keys.setAuto(1, PROJECT, ['LOJA']))
  assert.equal((await keys.auto(PROJECT)).until, null)
})

test('by itself it stops at a new key, another project, the date, the hour and another public key', async () => {
  await keys.setAuto(1, PROJECT, ['LOJA'])
  const refused = async (value: object) => {
    const answer = await give(ask(value), true)

    return answer.given ? 'given' : answer.reason
  }

  assert.equal(
    await refused({
      items: [
        { id: uuid(100), name: 'LOJA', updatedAt: SAVED },
        { id: uuid(101), name: 'BANCO', updatedAt: SAVED },
      ],
    }),
    'new_key',
  )
  // The name is what was seen: an id the server swaps does not pass for it.
  assert.equal(
    await refused({ items: [{ id: uuid(100), name: 'BANCO', updatedAt: SAVED }] }),
    'new_key',
  )
  assert.equal(await refused({ projectId: uuid(7) }), 'off')
  assert.equal(await refused({}), 'given')
  assert.equal(await refused({}), 'tried')
  assert.equal(
    await refused({
      askedAt: new Date(now).toISOString(),
      publicKey: generateDeviceKey().publicKey.toString('base64'),
    }),
    'other_computer',
  )
  const many = await Promise.all(
    Array.from({ length: AUTO_PER_HOUR }, (_, n) => refused({ cloudMachineId: uuid(20 + n) })),
  )

  assert.equal(many.filter((one) => one === 'given').length, AUTO_PER_HOUR - 1)
  assert.equal(many.filter((one) => one === 'limit').length, 1)
  now += 61 * 60_000
  assert.equal(await refused({ cloudMachineId: uuid(40) }), 'given')
  now += AUTO_LASTS_MS
  assert.equal(await refused({ cloudMachineId: uuid(41) }), 'expired')
  assert.equal((await keys.auto(PROJECT)).until, null)
})

test('someone else signing in meanwhile gets nothing sent in their name', async () => {
  const switched = cloudKeys({
    api: {
      userId: async () => {
        const was = userId

        userId = 'bia'

        return was
      },
      asHolder: (act: () => Promise<unknown>) => act(),
    } as never,
    call: (async () => {
      posts.push({} as never)
    }) as never,
    confirm: (async () => async () => undefined) as never,
    enrolledKey: async () => ({
      deviceId: 'laptop',
      privateKey: laptop.privateKey,
      state: 'enrolled',
    }),
    item: async (name: string) => stored(name),
  })

  await assert.rejects(switched.give(1, 'team', ask(), false))
  assert.deepEqual(posts, [])
})
