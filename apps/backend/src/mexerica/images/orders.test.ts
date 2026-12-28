// The life of an order, run over the store in memory and over the one the server uses.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { IMAGE_MAX_BYTES, imageQuote, readResult, termsDigest } from './fal'
import {
  cancelImage,
  CARD_TTL_MS,
  cleanPrompt,
  confirmImage,
  imageOrderView,
  proposeImage,
  SENDING_MS,
} from './orders'
import { GIVE_UP_MS, imageName, pursueImage, sweepImages } from './pursue'
import { eraseAccountImages, mongoImageOrderStore, mongoImageUsageStore } from './store'
import {
  answer,
  callOf,
  FILE_TOKEN,
  FILE_URL,
  imageWorld,
  KEY,
  memoryOrders,
  memoryUsage,
  noAnswer,
  PROMPT,
  REQUEST_ID,
} from './test-doubles'

import type { ImageOrder } from './types'
import type { Stores } from './test-doubles'

const makers: string[] = []
const newBot = () => {
  const userId = new ObjectId().toHexString()

  makers.push(userId)

  return { teamId: 'team-1', sessionId: `bot-${crypto.randomUUID()}`, userId }
}

/** The same life of an order over the store the server uses and over one in memory. */
function lifeOfAnOrder(stores: () => Stores) {
  let bot = newBot()
  let world = imageWorld(bot)
  let turns = 0

  beforeEach(() => {
    bot = newBot()
    world = imageWorld(bot, stores())
  })

  const read = async (id: string) => (await world.deps.orders.get(id))!

  async function propose(prompt = PROMPT) {
    const turn = { sessionId: bot.sessionId, turnKey: `turn-${String(++turns)}` }
    const order = await proposeImage(world.deps, bot, turn, { prompt, size: 'square' })

    if (typeof order === 'string') throw new Error(order)

    return order
  }
  const confirm = (order: ImageOrder) => confirmImage(world.deps, order, order.digest)

  async function confirmed() {
    const order = await confirm(await propose())

    if (typeof order === 'string') throw new Error(order)

    return order
  }

  test('asking sends nothing; the yes sends once; the image ends in the Bot files', async () => {
    const order = await propose()

    expect(order.state).toBe('waiting')
    expect(world.calls).toEqual([])
    const sent = await confirm(order)

    expect(sent).toMatchObject({ state: 'running', requestId: REQUEST_ID })
    expect(await pursueImage(world.deps, order._id)).toBe(true)
    const done = await read(order._id)

    expect(done).toMatchObject({ state: 'ready', file: { type: 'image/jpeg' } })
    expect([...world.saved.keys()]).toEqual([done.file!.id])
    expect(world.calls.map(callOf)).toEqual(['submit', 'status', 'result', 'token', 'download'])
  })

  test('the one send carries the text, one image, the safety check and the three headers', async () => {
    await confirmed()
    const [{ url, method, headers, body }] = world.calls as [(typeof world.calls)[0]]

    expect([method, url]).toEqual(['POST', 'https://queue.fal.run/fal-ai/flux/schnell'])
    expect(headers).toMatchObject({
      Authorization: `Key ${KEY}`,
      'X-Fal-Store-IO': '0',
      'X-Fal-No-Retry': '1',
    })
    expect(JSON.parse(headers['X-Fal-Object-Lifecycle-Preference']!)).toEqual({
      expiration_duration_seconds: 3600,
      initial_acl: { default: 'hide' },
    })
    expect(JSON.parse(body!)).toEqual({
      prompt: PROMPT,
      image_size: { width: 1024, height: 1024 },
      num_images: 1,
      enable_safety_checker: true,
      output_format: 'jpeg',
      sync_mode: false,
    })
  })

  test('the addresses are built here, and only the file host gets the file token', async () => {
    const { _id } = await confirmed()

    await pursueImage(world.deps, _id)
    const asked = `https://queue.fal.run/fal-ai/flux/requests/${REQUEST_ID}`

    expect(world.calls.map(({ url }) => url)).toEqual([
      'https://queue.fal.run/fal-ai/flux/schnell',
      `${asked}/status`,
      asked,
      'https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3',
      FILE_URL,
    ])
    const download = world.calls.at(-1)!

    expect(download.headers.Authorization).toBe(`Bearer ${FILE_TOKEN}`)
    expect(JSON.stringify(download)).not.toContain(KEY)
  })

  test('two yeses, one after the other or at once, send once and count once', async () => {
    const order = await propose()
    const both = await Promise.all(Array.from({ length: 8 }, () => confirm(order)))

    expect(both.every((one) => typeof one !== 'string')).toBe(true)
    await confirm(order)
    await confirm(await read(order._id))
    expect(world.count('submit')).toBe(1)
    // Two of the three of the day are left.
    for (let left = 2; left > 0; left--) await confirmed()
    expect(await confirm(await propose())).toBe('image_daily_limit')
    expect(world.count('submit')).toBe(3)
  })

  test('a yes to other terms than the kept ones sends nothing', async () => {
    const order = await propose()

    expect(await confirmImage(world.deps, order, 'f'.repeat(64))).toBe('image_order_changed')
    for (const changed of [
      { prompt: 'Something else' },
      { size: 'landscape' as const },
      { maxCostMicros: 1 },
      { botId: 'bot-other' },
      { ownerUserId: 'other' },
    ])
      expect(await confirm({ ...order, ...changed })).toBe('image_order_changed')
    // Changed together with its digest, it is no longer the kept one.
    const forged = { ...order, prompt: 'Something else' }

    expect(await confirm({ ...forged, digest: termsDigest(forged) })).toMatchObject({
      state: 'waiting',
    })
    expect(world.calls).toEqual([])
  })

  test('a card lapses, and a newer one takes the place of an open one', async () => {
    const old = await propose()
    const newer = await propose('Another picture')

    expect(await read(old._id)).toMatchObject({ state: 'canceled', problem: 'replaced' })
    world.pass(CARD_TTL_MS)
    expect(imageOrderView(newer, world.state.now).state).toBe('expired')
    expect(await confirm(newer)).toBe('image_order_expired')
    expect(world.calls).toEqual([])
  })

  test('one image per message', async () => {
    const turn = { sessionId: bot.sessionId, turnKey: `once-${bot.sessionId}` }
    const input = { prompt: PROMPT, size: 'square' as const }
    const asked = await Promise.all([
      proposeImage(world.deps, bot, turn, input),
      proposeImage(world.deps, bot, turn, input),
    ])

    expect(asked.filter((one) => one === 'image_one_per_message')).toHaveLength(1)
  })

  test('a server that stops before or during the send leaves it uncertain, never sent again', async () => {
    const order = await propose()

    // The claim is the last thing written before the request leaves.
    await world.deps.orders.claim(
      order._id,
      order.digest,
      world.state.now,
      new Date(world.state.now.getTime() + SENDING_MS),
    )
    await sweepImages(world.deps)
    expect((await read(order._id)).state).toBe('sending')
    world.pass(SENDING_MS)
    await sweepImages(world.deps)
    expect((await read(order._id)).state).toBe('uncertain')
    await confirm(await read(order._id))
    await sweepImages(world.deps)
    await pursueImage(world.deps, order._id)
    expect(world.calls).toEqual([])
  })

  test.each([
    ['a network failure after it left', noAnswer(true)],
    ['a redirect', { ok: false, sent: true, why: 'redirect' } as const],
    ['a server error', answer(500, {})],
    ['a timeout', answer(408, {})],
    ['an answer with no id', answer(200, { ok: true })],
    ['an id that is a path', answer(200, { request_id: '../../x/y' })],
  ])('%s is uncertain, and nothing is sent again', async (_name, reply) => {
    world.state.answers.submit = () => reply
    const order = await confirmed()

    expect(order.state).toBe('uncertain')
    expect(imageOrderView(order, world.state.now).mayHaveCharged).toBe(true)
    world.pass(GIVE_UP_MS)
    await sweepImages(world.deps)
    await confirm(order)
    expect(world.calls).toHaveLength(1)
  })

  test.each([
    ['unreachable', noAnswer(false)],
    ['key_refused', answer(401, {})],
    ['refused', answer(403, {})],
    ['refused', answer(422, {})],
    [
      'refused',
      answer(403, {
        detail:
          'User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing.',
      }),
    ],
  ] as const)('a sure refusal (%s) ends it, uncharged and not counted', async (problem, reply) => {
    world.state.answers.submit = () => reply
    world.state.settings.perDay = 1
    const order = await confirmed()

    expect(order).toMatchObject({ state: 'failed', problem })
    expect(imageOrderView(order, world.state.now).mayHaveCharged).toBe(false)
    expect(world.state.key?.status).toBe(problem === 'key_refused' ? 'invalid' : 'ok')
    world.state.key = { ...world.state.key!, status: 'ok' }
    delete (world.state.answers as Partial<typeof world.state.answers>).submit
    world.state.answers.submit = () => answer(200, { request_id: REQUEST_ID })
    expect((await confirmed()).state).toBe('running')
  })

  test('after a restart an order with an id is only asked about', async () => {
    const { _id } = await confirmed()
    const other = imageWorld(bot, { orders: world.deps.orders, usage: world.deps.usage })

    other.state.answers.status = () => answer(200, { status: 'IN_PROGRESS' })
    await sweepImages(other.deps)
    expect((await read(_id)).state).toBe('running')
    other.state.answers.status = () => answer(200, { status: 'COMPLETED' })
    await sweepImages(other.deps)
    expect((await read(_id)).state).toBe('ready')
    expect(other.count('submit')).toBe(0)
  })

  test('two servers asking at once save the image once', async () => {
    const { _id } = await confirmed()

    await Promise.all(Array.from({ length: 5 }, () => pursueImage(world.deps, _id)))
    expect(world.count('download')).toBe(1)
    expect(world.saved.size).toBe(1)
  })

  test('a server that stops after saving the file does not save it again', async () => {
    const { _id } = await confirmed()
    const { orders } = world.deps

    world.deps.orders = { ...orders, end: () => Promise.reject(new Error('stopped')) }
    await pursueImage(world.deps, _id).catch(() => undefined)
    expect((await read(_id)).state).toBe('running')
    world.deps.orders = orders
    world.pass(5 * 60_000)
    await sweepImages(world.deps)
    expect((await read(_id)).state).toBe('ready')
    expect(world.saved.size).toBe(1)
  })

  test('a file saved by an older server cannot be delivered on restart without verification', async () => {
    const sent = await confirmed()
    const file = { id: crypto.randomUUID(), name: 'fixture.jpg', type: 'image/jpeg' }
    const legacy = { ...sent, _id: crypto.randomUUID(), turnKey: 'legacy', file }

    await world.deps.orders.create(legacy)
    world.saved.set(file.id, { file, bytes: new Uint8Array([0xff, 0xd8, 0xff]) })

    await pursueImage(world.deps, legacy._id)
    const view = imageOrderView(await read(legacy._id), world.state.now)

    expect(view).toMatchObject({ state: 'failed', problem: 'bad_file' })
    expect(view.file).toBeUndefined()
    expect(world.held.has(file.id)).toBe(true)
    expect(await world.deps.files.saved(bot, file)).toBe(false)
    expect(world.calls.map(callOf)).toEqual(['submit'])
  })

  test('an order fal.ai no longer has, or that takes too long, ends in doubt', async () => {
    const first = await confirmed()

    world.state.answers.status = () => answer(404, {})
    await pursueImage(world.deps, first._id)
    expect(await read(first._id)).toMatchObject({ state: 'uncertain', problem: 'lost' })
    const second = await confirmed()

    world.state.answers.status = () => noAnswer(true)
    await pursueImage(world.deps, second._id)
    expect((await read(second._id)).state).toBe('running')
    world.pass(GIVE_UP_MS + 1)
    await sweepImages(world.deps)
    expect(await read(second._id)).toMatchObject({ state: 'uncertain', problem: 'lost' })
    expect(world.count('submit')).toBe(2)
  })

  const revoke = {
    'the key': () => {
      world.state.key = null
    },
    'the Bot': () => {
      world.state.bots = []
    },
    'the team': () => {
      world.state.owned = false
    },
    'the account': () => {
      world.state.leaving = true
    },
    'the emergency switch': () => {
      world.state.settings = { enabled: false, perDay: 3 }
    },
  }

  test.each(Object.keys(revoke) as (keyof typeof revoke)[])(
    'taking away %s holds at the yes, the send and the delivery',
    async (what) => {
      const early = await propose()

      revoke[what]()
      expect(['image_not_allowed', 'image_key_missing']).toContain((await confirm(early)) as string)
      expect(world.calls).toEqual([])

      world = imageWorld(bot, stores())
      const { orders } = world.deps

      world.deps.orders = {
        ...orders,
        claim: (...args) => {
          revoke[what]()

          return orders.claim(...args)
        },
      }
      expect(await confirmed()).toMatchObject({ state: 'failed', problem: 'revoked' })
      expect(world.calls).toEqual([])

      world = imageWorld(bot, stores())
      const running = await confirmed()

      world.state.answers.download = () => {
        revoke[what]()

        return answer(200, new Uint8Array([0xff, 0xd8, 0xff]))
      }
      await pursueImage(world.deps, running._id)
      expect(await read(running._id)).toMatchObject({ state: 'failed', problem: 'revoked' })
      expect(world.saved.size).toBe(0)
    },
  )

  test('a permission taken away while it runs stops it before it is asked about', async () => {
    const { _id } = await confirmed()

    world.state.bots = []
    await pursueImage(world.deps, _id)
    expect((await read(_id)).problem).toBe('revoked')
    expect(world.calls.map(callOf)).toEqual(['submit', 'cancel'])
  })

  test.each([
    ['a file that is not an image', 'bad_file', { download: () => answer(200, { html: '<p>' }) }],
    [
      'a file over the limit',
      'bad_file',
      { download: () => ({ ok: false, sent: true, why: 'too_large' }) as const },
    ],
    [
      'a file that redirects',
      'bad_file',
      { download: () => ({ ok: false, sent: true, why: 'redirect' }) as const },
    ],
    [
      'a file on another host',
      'bad_file',
      {
        result: () =>
          answer(200, {
            images: [{ url: 'https://evil.example/a.jpg' }],
            has_nsfw_concepts: [false],
          }),
      },
    ],
    [
      'an image held back by the safety check',
      'blocked',
      {
        result: () => answer(200, { images: [{ url: FILE_URL }], has_nsfw_concepts: [true] }),
      },
    ],
    [
      'an order fal.ai says failed',
      'refused',
      { status: () => answer(200, { status: 'COMPLETED', error: 'x' }) },
    ],
  ])('%s is not delivered', async (_name, problem, answers) => {
    Object.assign(world.state.answers, answers)
    const { _id } = await confirmed()

    await pursueImage(world.deps, _id)
    expect(await read(_id)).toMatchObject({ state: 'failed', problem })
    expect(world.saved.size).toBe(0)
  })

  test.each([
    ['missing', undefined],
    ['null', null],
    ['empty', []],
    ['extra verdict', [false, false]],
    ['conflicting verdicts', [false, true]],
    ['wrong type', ['false']],
  ])('a %s safety result is not fetched or saved', async (_label, verdict) => {
    world.state.answers.result = () =>
      answer(200, { images: [{ url: FILE_URL }], has_nsfw_concepts: verdict })
    const { _id } = await confirmed()

    await pursueImage(world.deps, _id)
    const order = await read(_id)

    expect(imageOrderView(order, world.state.now)).toMatchObject({
      state: 'failed',
      problem: 'bad_file',
    })
    expect(order.file).toBeUndefined()
    expect(world.saved.size).toBe(0)
    expect(world.calls.map(callOf)).toEqual(['submit', 'status', 'result'])
  })

  test('without an answer to the safety check nothing is fetched or saved', async () => {
    world.state.answers.result = () => noAnswer(true)
    const { _id } = await confirmed()

    await pursueImage(world.deps, _id)
    expect(await read(_id)).toMatchObject({ state: 'running' })
    world.pass(GIVE_UP_MS + 1)
    await sweepImages(world.deps)
    const order = await read(_id)

    expect(imageOrderView(order, world.state.now)).toMatchObject({
      state: 'uncertain',
      problem: 'lost',
    })
    expect(order.file).toBeUndefined()
    expect(world.saved.size).toBe(0)
    expect(world.count('submit')).toBe(1)
    expect(world.count('result')).toBe(2)
    expect(world.count('download')).toBe(0)
  })

  test('without room nothing is sent, and a file that no longer fits is said', async () => {
    world.state.room = false
    const order = await propose()

    expect(await confirm(order)).toBe('image_no_space')
    expect(world.calls).toEqual([])
    world.state.room = true
    world.state.full = true
    await confirm(order)
    await pursueImage(world.deps, order._id)
    expect(await read(order._id)).toMatchObject({ state: 'failed', problem: 'no_space' })
  })

  test('canceling a card sends nothing; canceling a sent one asks fal.ai and promises nothing', async () => {
    const open = await propose()

    expect((await cancelImage(world.deps, open)).state).toBe('canceled')
    await confirm(await read(open._id))
    expect(world.calls).toEqual([])
    const sent = await confirmed()
    const canceled = await cancelImage(world.deps, sent)

    expect(imageOrderView(canceled, world.state.now)).toMatchObject({
      state: 'canceled',
      mayHaveCharged: true,
    })
    expect(world.calls.map(callOf)).toEqual(['submit', 'cancel'])
    await sweepImages(world.deps)
    expect(world.saved.size).toBe(0)
  })

  test('canceled while it is being sent, fal.ai is asked to stop it', async () => {
    const order = await propose()

    world.state.answers.submit = async () => {
      await cancelImage(world.deps, await read(order._id))

      return answer(200, { request_id: REQUEST_ID })
    }
    expect(await confirm(order)).toMatchObject({ state: 'canceled' })
    expect(world.calls.map(callOf)).toEqual(['submit', 'cancel'])
  })

  test('canceled while the file is saved, the file goes to the trash', async () => {
    const order = await confirmed()
    const { files } = world.deps

    world.deps.files = {
      ...files,
      save: async (...args) => {
        const file = await files.save(...args)

        await cancelImage(world.deps, order)

        return file
      },
    }
    await pursueImage(world.deps, order._id)
    expect((await read(order._id)).state).toBe('canceled')
    expect(world.saved.size).toBe(0)
  })

  test('no address, id or key of fal.ai reaches the app, the record or the log', async () => {
    const { _id } = await confirmed()

    await pursueImage(world.deps, _id)
    const order = await read(_id)
    const view = JSON.stringify(imageOrderView(order, world.state.now))

    for (const text of [view, JSON.stringify(world.logs)])
      for (const hidden of ['fal.media', 'fal.run', REQUEST_ID, FILE_TOKEN, KEY])
        expect(text).not.toContain(hidden)
    for (const hidden of ['fal.media', 'fal.run', FILE_TOKEN, KEY])
      expect(JSON.stringify(order)).not.toContain(hidden)
    expect(JSON.stringify(world.logs)).not.toContain(PROMPT)
  })

  test('a text with a key in it, or a day already spent, sends nothing', async () => {
    const secret = ['Draw ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_')
    const turn = { sessionId: bot.sessionId, turnKey: 'secret' }

    expect(await proposeImage(world.deps, bot, turn, { prompt: secret, size: 'square' })).toBe(
      'image_secret',
    )
    world.state.settings.perDay = 1
    await confirmed()
    const next = await propose()

    expect(await confirm(next)).toBe('image_daily_limit')
    expect(world.count('submit')).toBe(1)
    world.pass(24 * 60 * 60_000)
    expect((await confirmed()).state).toBe('running')
  })
}

describe('an order, with everything in memory', () => {
  lifeOfAnOrder(() => ({ orders: memoryOrders(), usage: memoryUsage() }))
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('an order, in MongoDB', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await Promise.all(makers.map(eraseAccountImages))
    await closeDb()
  })
  lifeOfAnOrder(() => ({
    orders: mongoImageOrderStore(() => Promise.resolve(false)),
    usage: mongoImageUsageStore(),
  }))
})

test('the most an image costs is rounded up to the megapixel', () => {
  expect(imageQuote('square').maxCostMicros).toBe(6000)
  expect(imageQuote('landscape').maxCostMicros).toBe(3000)
  expect(imageQuote('portrait').maxCostMicros).toBe(3000)
  expect(IMAGE_MAX_BYTES).toBeGreaterThan(1024 * 1024 * 3)
})

test('only an address on one of the file hosts is taken from a result', () => {
  const urlOf = (url: string) =>
    readResult(
      new TextEncoder().encode(JSON.stringify({ images: [{ url }], has_nsfw_concepts: [false] })),
    )

  expect(urlOf(FILE_URL)).toEqual({ url: FILE_URL })
  for (const url of [
    'http://v3b.fal.media/files/a.jpg',
    'https://v3b.fal.media:8443/files/a.jpg',
    'https://user@v3b.fal.media/files/a.jpg',
    'https://v3b.fal.media.evil.example/a.jpg',
    'https://queue.fal.run/a.jpg',
    'data:image/jpeg;base64,/9j/',
    'nonsense',
  ])
    expect(urlOf(url)).toEqual({ problem: 'bad_file' })
})

test('nothing in the text can hide from who confirms it, and it names the file', () => {
  expect(cleanPrompt('  a\u202eb\u0000c\u200b\r\nd 👩‍🌾 ')).toBe('abc\nd 👩‍🌾')
  expect(imageName('Uma cesta: "tangerinas" / mesa', 'image/jpeg')).toBe(
    'Uma cesta tangerinas mesa.jpg',
  )
  expect(imageName('🍊', 'image/png')).toBe('image.png')
})
