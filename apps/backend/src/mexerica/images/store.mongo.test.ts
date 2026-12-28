import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import * as outbound from '@/lib/net/safe-outbound'
import { deleteAllPersonalCredentials } from '@/lib/personal-credentials'
import { LocalDiskProvider } from '@/mexerica/bot-storage/providers/local'
import { createBotStorageObjectRoutes } from '@/mexerica/bot-storage/routes'
import {
  storageFiles,
  storageQuotas,
  storageSpaces,
  storageUsage,
} from '@/mexerica/bot-storage/store'
import { signStorageTicket } from '@/mexerica/bot-storage/ticket'
import { restoreFile } from '@/mexerica/bot-storage/trash'

import { IMAGES_TEAM_DATA } from '../team-data/images-data'

import { endAccountImages, endTeamImages, stopBotImages } from './bot-gone'
import { botImageFiles } from './files'
import { confirmImage, proposeImage } from './orders'
import { pursueImage } from './pursue'
import {
  eraseAccountImages,
  imageChoiceCollection,
  imageKeyCollection,
  imageOrderCollection,
  imageUsageCollection,
  mongoImageChoiceStore,
  mongoImageKeyStore,
  mongoImageOrderStore,
  mongoImageUsageStore,
} from './store'
import { imageRouteDeps } from './wiring'
import { answer, imageWorld, JPEG, noAnswer, PROMPT, REQUEST_ID } from './test-doubles'

import type { ImageOrder } from './types'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'

const kept = () => Promise.resolve(false)
const id = () => new ObjectId().toHexString()
const botOf = (userId: string) => ({ teamId: id(), sessionId: `bot-${id()}`, userId })
const stores = () => ({ orders: mongoImageOrderStore(kept), usage: mongoImageUsageStore() })
const liveKey = (userId: string) => ({
  userId,
  provider: 'fal' as const,
  secret: encryptLinearSecret('fixture-key'),
  revision: 'r',
  last4: '-key',
  status: 'ok' as const,
  checkedAt: new Date(),
  updatedAt: new Date(),
})
const byText = (a: string, b: string) => a.localeCompare(b)
const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const eachEraser = async (kind: 'eraseAccount' | 'eraseTeam', of: string) => {
  for (const erase of new Set(IMAGES_TEAM_DATA.map((entry) => entry[kind]))) await erase?.(of)
}
const turn = () => ({ sessionId: 'chat', turnKey: id() })
const input = { prompt: PROMPT, size: 'landscape' as const }

describe.skipIf(!process.env.TEST_MONGODB_URI)('images with MongoDB', () => {
  let root = ''

  beforeAll(async () => {
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'c'.repeat(64)
    root = await mkdtemp(join(tmpdir(), 'images-'))
    await connectDb()
  })
  afterAll(async () => {
    if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
    await Promise.all(makers.map(eraseAccountImages))
    for (const rows of [storageFiles(), storageSpaces()])
      await rows.deleteMany({ teamId: { $in: teams } } as never)
    await storageUsage().deleteMany({ _id: { $in: makers } })
    await storageQuotas().deleteMany({ _id: { $in: makers } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })
  const teams: string[] = []
  const makers: string[] = []
  const maker = () => {
    const bot = botOf(id())

    makers.push(bot.userId)
    teams.push(bot.teamId)

    return bot
  }

  test("the image is kept in the Bot's own private files, within the maker's room", async () => {
    const bot = maker()
    let limit: number | null = null
    const context: BotStorageContext = {
      provider: new LocalDiskProvider(root),
      limit: () => Promise.resolve(limit),
      maxFileBytes: 20 * 1024 * 1024,
      trashDays: 30,
    }
    const world = imageWorld(bot, stores())

    world.deps.files = botImageFiles(() => context)
    const order = await proposeImage(world.deps, bot, turn(), input)

    if (typeof order === 'string') throw new Error(order)
    limit = 1024
    expect(await confirmImage(world.deps, order, order.digest)).toBe('image_no_space')
    limit = null
    await confirmImage(world.deps, order, order.digest)
    expect(await pursueImage(world.deps, order._id)).toBe(true)
    const done = await world.deps.orders.get(order._id)
    const file = await storageFiles().findOne({ _id: done!.file!.id })
    const space = await storageSpaces().findOne({ _id: file!.spaceId })

    expect(done!.state).toBe('ready')
    expect(space).toMatchObject({ kind: 'bot', ref: bot.sessionId, payerUserId: bot.userId })
    expect(file).toMatchObject({
      folder: 'artifacts',
      name: `${PROMPT}.jpg`,
      state: 'ready',
      contentType: 'image/jpeg',
      size: JPEG.byteLength,
      createdBy: { botSessionId: bot.sessionId },
    })
    expect(JSON.stringify(file)).not.toContain('fal')
    const stored = await context.provider.read(file!.objectKey)

    expect(new Uint8Array(await new Response(stored!.body).arrayBuffer())).toEqual(JPEG)
    await world.deps.files.drop(bot, done!.file!)
    expect((await storageFiles().findOne({ _id: file!._id }))?.trashedAt).toBeDefined()
  })

  test('an unverified file held on restart cannot be restored or opened with an existing link', async () => {
    const bot = maker()
    const context = {
      provider: new LocalDiskProvider(root),
      maxFileBytes: 20 * 1024 * 1024,
      trashDays: 30,
    }
    const world = imageWorld(bot, stores())

    world.deps.files = botImageFiles(() => context)
    const order = await proposeImage(world.deps, bot, turn(), input)

    if (typeof order === 'string') throw new Error(order)
    await confirmImage(world.deps, order, order.digest)
    const legacy = await world.deps.files.save(
      bot,
      { name: 'fixture.jpg', type: 'image/jpeg', bytes: JPEG },
      () => Promise.resolve(true),
    )

    if (!legacy || legacy === 'no_space') throw new Error('missing fixture file')
    await imageOrderCollection().updateOne({ _id: order._id }, { $set: { file: legacy } })
    const api = createBotStorageObjectRoutes({
      settings: () => ({ ...config.mexericaBotStorage, enabled: true }),
      context: () => context,
    })
    const app = new Hono().route('/', api).onError(errorHandler)
    const { ticket } = signStorageTicket(legacy.id, 'get')

    expect((await app.request(`/objects/${ticket}`)).status).toBe(200)
    await pursueImage(world.deps, order._id)
    expect(await world.deps.orders.get(order._id)).toMatchObject({
      state: 'failed',
      problem: 'bad_file',
    })
    const held = await storageFiles().findOne({ _id: legacy.id })

    expect(held).toMatchObject({
      state: 'unavailable',
      safetyHeld: true,
      trashedAt: expect.any(Date),
    })
    expect(held?.purgeAfter).toBeUndefined()
    await expect(restoreFile(context, held!)).rejects.toThrow('This file is not available')
    expect((await app.request(`/objects/${ticket}`)).status).toBe(404)
    expect(await context.provider.read(held!.objectKey)).not.toBeNull()
  })

  test('the first uses of a day at once are all counted', async () => {
    const usage = mongoImageUsageStore()
    const bot = maker()
    const taken = await Promise.all(
      Array.from({ length: 6 }, () => usage.reserve(bot, '2026-12-22', 6)),
    )

    expect(taken.every(Boolean)).toBe(true)
    expect(await usage.reserve(bot, '2026-12-22', 6)).toBe(false)
    await usage.release(bot, '2026-12-22')
    expect(await usage.reserve(bot, '2026-12-22', 6)).toBe(true)
  })

  test('each Bot is let in apart, and one person never sees the choice of another', async () => {
    const [mine, other] = [maker().userId, maker().userId]
    const choices = mongoImageChoiceStore(kept)

    await choices.allowBot(mine, 'a', true)
    await choices.allowBot(mine, 'b', true)
    await choices.allowBot(mine, 'a', false)
    expect(await choices.bots(mine)).toEqual(['b'])
    expect(await choices.bots(other)).toEqual([])
  })

  test.each(['asked for', 'final'])(
    'with the deletion %s, the account keeps nothing, not even what is saved later',
    async (how) => {
      const bot = maker()
      const world = imageWorld(bot, stores())
      const at = new Date()

      await mongoImageKeyStore().put({
        userId: bot.userId,
        provider: 'fal',
        secret: world.sealer.seal('x'),
        revision: 'r',
        last4: '6789',
        status: 'ok',
        checkedAt: at,
        updatedAt: at,
      })
      await mongoImageChoiceStore(kept).allowBot(bot.userId, bot.sessionId, true)
      const order = await proposeImage(world.deps, bot, turn(), input)

      if (typeof order === 'string') throw new Error(order)
      await confirmImage(world.deps, order, order.digest)
      const left = () =>
        Promise.all([
          imageKeyCollection().countDocuments({ userId: new ObjectId(bot.userId) }),
          imageChoiceCollection().countDocuments({ _id: bot.userId }),
          imageOrderCollection().countDocuments({ ownerUserId: bot.userId }),
          imageUsageCollection().countDocuments({ payerUserId: bot.userId }),
        ])

      expect(await left()).toEqual([1, 1, 1, 1])
      if (how === 'asked for') await deleteAllPersonalCredentials(bot.userId)
      else for (const { eraseAccount } of IMAGES_TEAM_DATA) await eraseAccount?.(bot.userId)
      expect(await left()).toEqual([0, 0, 0, 0])
      await pursueImage(world.deps, order._id)
      world.deps.orders = mongoImageOrderStore(() => Promise.resolve(true))
      const late = proposeImage(world.deps, bot, turn(), input)

      expect(await late.catch((error: { code?: string }) => error.code)).toBe(
        'account_deletion_pending',
      )
      expect(await left()).toEqual([0, 0, 0, 0])
    },
  )

  test('a deleted Bot asks fal.ai to stop what it sent, and only that', async () => {
    const [gone, stays] = [maker(), maker()]
    const worlds = [gone, stays].map((bot) => imageWorld(bot, stores()))

    for (const [index, bot] of [gone, stays].entries()) {
      const { deps } = worlds[index]!

      for (const sent of [true, false]) {
        const order = await proposeImage(deps, bot, turn(), input)

        if (typeof order === 'string') throw new Error(order)
        if (sent) await confirmImage(deps, order, order.digest)
      }
    }
    const [world, other] = worlds

    await stopBotImages(gone.sessionId, world!.deps)
    expect(world!.count('cancel')).toBe(1)
    expect(world!.calls.at(-1)!.url).toContain(REQUEST_ID)
    expect(other!.count('cancel')).toBe(0)
    const states = (botId: string) =>
      imageOrderCollection()
        .find({ botId })
        .toArray()
        .then((rows) => rows.map(({ state }) => state).sort((a, b) => a.localeCompare(b)))

    expect(await states(gone.sessionId)).toEqual(['canceled', 'running'])
    expect(await states(stays.sessionId)).toEqual(['running', 'waiting'])
  })

  test('a send under way when the Bot goes is stopped once fal.ai answers', async () => {
    const bot = maker()
    const world = imageWorld(bot, stores())

    world.state.answers.submit = async () => {
      await stopBotImages(bot.sessionId, world.deps)
      expect(world.count('cancel')).toBe(0)
      await imageOrderCollection().deleteMany({ botId: bot.sessionId })

      return answer(200, { request_id: REQUEST_ID })
    }
    const order = await proposeImage(world.deps, bot, turn(), input)

    if (typeof order === 'string') throw new Error(order)
    await confirmImage(world.deps, order, order.digest)
    expect(world.count('cancel')).toBe(1)
    expect(await imageOrderCollection().countDocuments({ botId: bot.sessionId })).toBe(0)
  })

  test('without a key or an answer from fal.ai, the Bot goes all the same', async () => {
    const bot = maker()
    const world = imageWorld(bot, stores())
    const order = await proposeImage(world.deps, bot, turn(), input)

    if (typeof order === 'string') throw new Error(order)
    await confirmImage(world.deps, order, order.digest)
    world.state.answers.cancel = () => noAnswer(true)
    await stopBotImages(bot.sessionId, world.deps)
    expect(world.count('cancel')).toBe(1)
    world.state.key = null
    await stopBotImages(bot.sessionId, world.deps)
    expect(world.count('cancel')).toBe(1)
  })

  type Maker = ReturnType<typeof botOf>
  const put = async (bot: Maker, state: ImageOrder['state']) => {
    const order = await proposeImage(imageWorld(bot, stores()).deps, bot, turn(), input)

    if (typeof order === 'string') throw new Error(order)
    const requestId = crypto.randomUUID()

    await imageOrderCollection().updateOne(
      { _id: order._id },
      { $set: { state, ...(state === 'running' ? { requestId } : {}) } },
    )

    return { id: order._id, requestId }
  }
  const stateOf = async (order: { id: string }) =>
    (await imageOrderCollection().findOne({ _id: order.id }))?.state
  const stopped = (urls: string[]) =>
    urls.map((url) => /requests\/([^/]+)\/cancel$/u.exec(url)?.[1] ?? url).sort(byText)

  // The neighbour is as close as can be: another Bot, or another team, of the same person.
  test.each([
    [
      'Bot',
      stopBotImages,
      (bot: Maker) => bot.sessionId,
      (bot: Maker) => ({ ...bot, sessionId: 'x' + id() }),
    ],
    [
      'team',
      endTeamImages,
      (bot: Maker) => bot.teamId.toUpperCase(),
      (bot: Maker) => ({ ...maker(), userId: bot.userId }),
    ],
    [
      'account',
      endAccountImages,
      (bot: Maker) => bot.userId,
      (bot: Maker) => ({ ...maker(), teamId: bot.teamId }),
    ],
  ] as const)(
    'a deleted %s has all it sent stopped, its neighbour nothing, and a fal.ai that is down holds nobody',
    async (_kind, end, idOf, neighbour) => {
      const bot = maker()
      const { deps, state, calls } = imageWorld(bot, stores())
      const sent = [await put(bot, 'running'), await put(bot, 'running')]
      const other = await put(neighbour(bot), 'running')

      // Any person's order would find a key here: only the choice of orders protects the others.
      deps.keys.get = () => Promise.resolve(state.key)
      state.answers.cancel = () => Promise.reject(new Error('down'))
      await end(idOf(bot), deps)
      expect(stopped(calls.map(({ url }) => url))).toEqual(
        sent.map(({ requestId }) => requestId).sort(byText),
      )
      expect(await stateOf(other)).toBe('running')
    },
  )

  test('stopping closes what is not known to be sent, and sees a send accepted at that moment', async () => {
    const bot = maker()
    const { deps, calls } = imageWorld(bot, stores())
    // A new card replaces the one still waiting, so that one comes last.
    const racing = await put(bot, 'sending')
    const open = [await put(bot, 'sending'), await put(bot, 'uncertain'), await put(bot, 'waiting')]
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own this below
    const real = Collection.prototype.updateMany
    const spy = spyOn(Collection.prototype, 'updateMany').mockImplementationOnce(async function (
      this: Collection,
      ...args: Parameters<typeof real>
    ) {
      await stores().orders.accepted(racing.id, racing.requestId, new Date())

      return real.apply(this, args)
    })

    try {
      await stopBotImages(bot.sessionId, deps)
    } finally {
      spy.mockRestore()
    }
    expect(stopped(calls.map(({ url }) => url))).toEqual([racing.requestId])
    expect(await Promise.all(open.map(stateOf))).toEqual(['canceled', 'canceled', 'canceled'])
  })

  test('a send under way when the account goes is stopped with the key it was sent with', async () => {
    const bot = maker()
    const world = imageWorld(bot, stores())

    world.state.answers.submit = async () => {
      await endAccountImages(bot.userId, world.deps)
      world.state.key = null

      return answer(200, { request_id: REQUEST_ID })
    }
    const order = await proposeImage(world.deps, bot, turn(), input)

    if (typeof order === 'string') throw new Error(order)
    await confirmImage(world.deps, order, order.digest)
    expect(world.count('cancel')).toBe(1)
    expect(await stateOf({ id: order._id })).toBeUndefined()
  })

  test.each([
    [
      'account deletion that is asked for',
      (bot: Maker) => deleteAllPersonalCredentials(bot.userId),
    ],
    ['final account deletion', (bot: Maker) => eachEraser('eraseAccount', bot.userId)],
    ['team deletion', (bot: Maker) => eachEraser('eraseTeam', bot.teamId)],
    [
      'key refused to an account being deleted',
      (bot: Maker) => imageRouteDeps().removeAll(bot.userId),
    ],
  ] as const)('the %s asks fal.ai while the key is still there', async (_name, end) => {
    const bot = maker()
    const order = await put(bot, 'running')

    await mongoImageKeyStore().put(liveKey(bot.userId))
    const asked = spyOn(outbound, 'pinnedFetch').mockImplementation(() =>
      Promise.resolve(new Response('{}', { status: 202 })),
    )

    try {
      await end(bot)
      expect(stopped(asked.mock.calls.map(([url]) => url))).toEqual([order.requestId])
      expect(JSON.stringify(asked.mock.calls[0])).toContain('Key fixture-key')
    } finally {
      asked.mockRestore()
    }
    expect(await stateOf(order)).toBeUndefined()
  })

  test('a fal.ai that never answers keeps neither the images nor the other accounts waiting', async () => {
    const bot = maker()
    const order = await put(bot, 'running')
    const accounts = db().collection('personal_credentials')
    const { insertedId } = await accounts.insertOne({ userId: bot.userId, provider: 'linear' })
    const silent = () => new Promise<never>(() => undefined)
    const asked = spyOn(outbound, 'pinnedFetch').mockImplementation(silent)

    try {
      await mongoImageKeyStore().put(liveKey(bot.userId))
      await deleteAllPersonalCredentials(bot.userId)
      expect(stopped(asked.mock.calls.map(([url]) => url))).toEqual([order.requestId])
    } finally {
      asked.mockRestore()
    }
    expect(await accounts.countDocuments({ _id: insertedId })).toBe(0)
    expect(await imageKeyCollection().countDocuments({ userId: new ObjectId(bot.userId) })).toBe(0)
    expect(await stateOf(order)).toBeUndefined()
  })

  test('a key that cannot be read holds no account back', async () => {
    const bot = maker()
    const { deps, count } = imageWorld(bot, stores())
    const order = await put(bot, 'running')

    deps.keys.get = () => Promise.reject(new Error('database unavailable'))
    await endAccountImages(bot.userId, deps)
    expect(count('cancel')).toBe(0)
    expect(await stateOf(order)).toBeUndefined()
  })

  test('what is saved as the deletion is asked for goes alone, so what fal.ai has is still stopped', async () => {
    const bot = maker()
    const { deps, calls } = imageWorld(bot, stores())
    const sent = await put(bot, 'running')
    const asked = () => Promise.resolve(true)
    const refused = { code: 'account_deletion_pending' }
    const late = { ...deps, orders: mongoImageOrderStore(asked) }

    await expect(proposeImage(late, bot, turn(), input)).rejects.toMatchObject(refused)
    await expect(
      mongoImageChoiceStore(asked).allowBot(bot.userId, bot.sessionId, true),
    ).rejects.toMatchObject(refused)
    expect(await imageChoiceCollection().countDocuments({ _id: bot.userId })).toBe(0)
    const left = await imageOrderCollection().find({ ownerUserId: bot.userId }).toArray()

    expect(left.map(({ _id }) => _id)).toEqual([sent.id])
    await endAccountImages(bot.userId, deps)
    expect(stopped(calls.map(({ url }) => url))).toEqual([sent.requestId])
  })

  test("a deleted team takes its orders and nobody else's", async () => {
    const [gone, stays] = [maker(), maker()]

    for (const bot of [gone, stays])
      await proposeImage(imageWorld(bot, stores()).deps, bot, turn(), input)
    for (const { eraseTeam } of IMAGES_TEAM_DATA) await eraseTeam?.(gone.teamId)
    expect(await imageOrderCollection().countDocuments({ teamId: gone.teamId })).toBe(0)
    expect(await imageOrderCollection().countDocuments({ teamId: stays.teamId })).toBe(1)
  })
})
