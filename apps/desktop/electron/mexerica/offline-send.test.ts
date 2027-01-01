import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { DeliveryFailure, refusedDelivery } from './delivery-failure.ts'
import { offlineOutbox } from './offline-outbox.ts'
import { BUSY_RETRIES, offlineSender, TOO_OLD_MS } from './offline-send.ts'

import type { KeptSend, OutboxScope } from './offline-outbox.ts'
import type { SendPorts } from './offline-send.ts'

const codec = {
  seal: (value: string) => Buffer.from(value),
  open: (bytes: Buffer) => bytes.toString(),
}
const scope: OutboxScope = { hub: 'hub-a', userId: 'ana', teamId: 'team-a', sessionId: 's1' }
const message = (id: string, more: Partial<KeptSend> = {}): KeptSend => ({
  id,
  state: 'offline',
  createdAt: Date.now(),
  message: { id, role: 'user', parts: [{ type: 'text', text: `text ${id}` }] },
  request: { runtimeId: 'r1' },
  first: false,
  files: [],
  ...more,
})

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'offline-send-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

type Account = { hub: string; userId: string }

/** A server that takes each id once, as chat-receipts/send-once does, however often it arrives. */
function setup(overrides: Partial<SendPorts<Account>> = {}) {
  const box = () => offlineOutbox(root, codec)
  const world = {
    account: { hub: 'hub-a', userId: 'ana' } as Account | null,
    online: true,
    posts: [] as string[],
    ran: [] as string[],
    delivered: [] as string[],
    bodies: [] as unknown[],
    onces: [] as boolean[],
    waits: [] as number[],
    wake: () => {},
    answer: (_id: string): void => {},
  }
  const sender = offlineSender<Account>(box, {
    account: async () => world.account,
    online: () => world.online,
    once: async () => true,
    arrived: async () => false,
    upload: async () => [],
    async post(_account, _scope, send, body, once) {
      world.posts.push(send.id)
      world.bodies.push(body)
      world.onces.push(once)
      if (!world.ran.includes(send.id)) world.ran.push(send.id)
      world.answer(send.id)
    },
    delivered: (_scope, id) => world.delivered.push(id),
    wait: (run, ms) => {
      world.waits.push(ms)
      world.wake = run

      return () => {}
    },
    ...overrides,
  })

  return { box, sender, world }
}

test('what waited while offline goes in order once the connection is back', async () => {
  const { box, sender, world } = setup()

  world.online = false
  for (const id of ['a', 'b', 'c']) await box().enqueue(scope, message(id))
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.posts, [])

  world.online = true
  world.wake()
  await sender.settled()
  assert.deepEqual(world.posts, ['a', 'b', 'c'])
  assert.deepEqual(world.delivered, ['a', 'b', 'c'])
  assert.deepEqual(await box().list(scope), [])
})

test('a lost answer sends the same id again, and the message runs once', async () => {
  const { box, sender, world } = setup()
  let lost = 2

  world.answer = () => {
    if (lost-- > 0) throw new DeliveryFailure(0)
  }
  await box().enqueue(scope, message('a'))
  await box().enqueue(scope, message('b'))
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.posts, ['a'], 'the next one waits for the first')
  // The app closed here would find it on disk just the same.
  assert.equal((await box().list(scope))[0]?.state, 'unconfirmed')
  world.wake()
  await sender.settled()
  world.wake()
  await sender.settled()
  assert.deepEqual(world.posts, ['a', 'a', 'a', 'b'])
  assert.deepEqual(world.ran, ['a', 'b'])
  assert.deepEqual(world.waits, [2000, 4000])
  assert.deepEqual(await box().list(scope), [])
})

test('a refusal waits for its person and does not hold what came after', async () => {
  const { box, sender, world } = setup()

  world.answer = (id) => {
    if (id === 'a') throw new DeliveryFailure(403, 'forbidden')
  }
  await box().enqueue(scope, message('a'))
  await box().enqueue(scope, message('b'))
  sender.kick()
  await sender.settled()
  assert.deepEqual(
    (await box().list(scope)).map(({ id, state }) => [id, state]),
    [['a', 'failed']],
  )
  assert.deepEqual(world.delivered, ['b'])
})

test('a message older than a day never goes by itself', async () => {
  const { box, sender, world } = setup()

  await box().enqueue(scope, message('old', { createdAt: Date.now() - TOO_OLD_MS - 1 }))
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.posts, [])
  assert.equal((await box().list(scope))[0]?.state, 'failed')
})

test('another account, another server or a sign-out sends nothing', async () => {
  const { box, sender, world } = setup()

  await box().enqueue(scope, message('a'))
  for (const account of [null, { hub: 'hub-a', userId: 'bia' }, { hub: 'hub-b', userId: 'ana' }]) {
    world.account = account
    sender.kick()
    await sender.settled()
  }
  assert.deepEqual(world.posts, [])
  assert.equal((await box().list(scope)).length, 1)
})

test('files go up before the message, and a cancel meanwhile sends nothing', async () => {
  const file = { path: '/x', name: 'a.pdf', size: 1, contentType: null }
  const reference = { groupId: 'g1', expiresAt: '2030-01-01', files: [] }
  const first = setup({ upload: async () => [reference] })

  await first.box().enqueue(scope, message('a', { files: [file] }))
  first.sender.kick()
  await first.sender.settled()
  assert.deepEqual((first.world.bodies[0] as { parts: unknown[] }).parts.at(-1), {
    type: 'data-attachment',
    data: { type: 'transfer-upload', status: 'ready', ...reference },
  })

  const second = setup({
    upload: async (_account, _scope, send) => {
      await second.box().remove(scope, send.id)

      return [reference]
    },
  })

  await second.box().enqueue(scope, message('b', { files: [file] }))
  second.sender.kick()
  await second.sender.settled()
  assert.deepEqual(second.world.posts, [])
})

test('an older server never gets files or a second copy of an uncertain message', async () => {
  const seen = new Set<string>()
  const { box, sender, world } = setup({
    once: async () => false,
    arrived: async (_account, _scope, id) => seen.has(id),
  })
  const file = { path: '/x', name: 'a.pdf', size: 1, contentType: null }

  world.answer = () => {
    throw new DeliveryFailure(0)
  }
  await box().enqueue(scope, message('file', { files: [file] }))
  await box().enqueue(scope, message('text'))
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.posts, ['text'])
  assert.deepEqual(world.onces, [false])
  assert.equal((await box().list(scope))[0]?.state, 'failed')
  world.wake()
  await sender.settled()
  assert.deepEqual(world.posts, ['text'], 'not posted again without knowing')
  seen.add('text')
  world.wake()
  await sender.settled()
  assert.deepEqual(world.delivered, ['text'])
})

const busyAi = () => new DeliveryFailure(409, 'runtime_not_accepting_message')

test('while the AI is busy the message waits, then goes once and before the ones after it', async () => {
  const { box, sender, world } = setup()
  let refusals = 5
  const taken: string[] = []

  world.answer = (id) => {
    if (refusals-- > 0) throw busyAi()
    taken.push(id)
  }
  await box().enqueue(scope, message('a'))
  await box().enqueue(scope, message('b'))
  sender.kick()
  await sender.settled()
  const [first] = await box().list(scope)

  assert.deepEqual([first?.state, first?.sent, first?.busy], ['offline', false, 1])
  for (let tries = 0; tries < 5; tries++) {
    world.wake()
    await sender.settled()
  }
  assert.deepEqual(world.waits, [500, 1000, 2000, 3000, 3000])
  assert.deepEqual(world.posts, ['a', 'a', 'a', 'a', 'a', 'a', 'b'])
  assert.deepEqual(taken, ['a', 'b'])
  assert.deepEqual(await box().list(scope), [])
})

test('after the last try the message stays, and its person can send it again', async () => {
  const { box, sender, world } = setup()

  world.answer = () => {
    throw busyAi()
  }
  await box().enqueue(scope, message('a'))
  sender.kick()
  await sender.settled()
  for (let tries = 0; tries < BUSY_RETRIES + 5; tries++) {
    world.wake()
    await sender.settled()
  }
  assert.equal(world.posts.length, 1 + BUSY_RETRIES)
  const [kept] = await box().list(scope)

  assert.deepEqual([kept?.state, kept?.busy], ['failed', 1 + BUSY_RETRIES])
  world.answer = () => {}
  await box().update(scope, 'a', { state: 'offline', busy: undefined })
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.delivered, ['a'])
})

test('cancelled while the AI is busy, it is never posted again', async () => {
  const { box, sender, world } = setup()

  world.answer = () => {
    throw busyAi()
  }
  await box().enqueue(scope, message('a'))
  sender.kick()
  await sender.settled()
  await box().remove(scope, 'a')
  world.wake()
  await sender.settled()
  assert.deepEqual(world.posts, ['a'])
  assert.deepEqual(await box().list(scope), [])
})

test('only refusals in a row count, and a lost connection keeps its own pace', async () => {
  const { box, sender, world } = setup()
  const answers = [busyAi(), new DeliveryFailure(0), busyAi()]

  world.answer = () => {
    const next = answers.shift()

    if (next) throw next
  }
  await box().enqueue(scope, message('a'))
  sender.kick()
  await sender.settled()
  for (let tries = 0; tries < 3; tries++) {
    world.wake()
    await sender.settled()
  }
  assert.deepEqual(world.waits, [500, 2000, 500])
  assert.deepEqual(world.delivered, ['a'])
})

test('a message for an agent being updated stays on disk and goes once at the end', async () => {
  let updating = true
  const { box, sender, world } = setup({ held: ({ id }) => updating && id === 'a' })

  await box().enqueue(scope, message('a', { busy: 1 }))
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.posts, [])
  assert.deepEqual(
    (await box().list(scope)).map(({ id, state, busy }) => [id, state, busy]),
    [['a', 'offline', 1]],
  )

  updating = false
  sender.kick()
  sender.kick()
  await sender.settled()
  assert.deepEqual(world.posts, ['a'])
  assert.deepEqual(await box().list(scope), [])
})

test('an agent of this computer the server does not see yet is waited for', async () => {
  const { box, sender, world } = setup()
  let away = true

  world.answer = (id) => {
    if (id === 'b' || away) throw refusedDelivery(409, 'runtime_offline', id === 'a')
  }
  await box().enqueue(scope, message('a'))
  await box().enqueue({ ...scope, sessionId: 's2' }, message('b'))
  sender.kick()
  await sender.settled()
  assert.equal((await box().list(scope))[0]?.state, 'offline')
  assert.equal((await box().list({ ...scope, sessionId: 's2' }))[0]?.state, 'failed')

  away = false
  world.wake()
  await sender.settled()
  assert.deepEqual(world.delivered, ['a'])
})
