import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { deleteAllPersonalCredentials } from '@/lib/personal-credentials'
import { LocalDiskProvider } from '@/mexerica/bot-storage/providers/local'
import {
  storageFiles,
  storageQuotas,
  storageSpaces,
  storageUsage,
} from '@/mexerica/bot-storage/store'

import { IMAGES_TEAM_DATA } from '../team-data/images-data'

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
import { imageWorld, JPEG, PROMPT } from './test-doubles'

import type { BotStorageContext } from '@/mexerica/bot-storage/files'

const kept = () => Promise.resolve(false)
const id = () => new ObjectId().toHexString()
const botOf = (userId: string) => ({ teamId: id(), sessionId: `bot-${id()}`, userId })
const stores = () => ({ orders: mongoImageOrderStore(kept), usage: mongoImageUsageStore() })
const turn = () => ({ sessionId: 'chat', turnKey: id() })
const input = { prompt: PROMPT, size: 'landscape' as const }

describe.skipIf(!process.env.TEST_MONGODB_URI)('images with MongoDB', () => {
  let root = ''

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'images-'))
    await connectDb()
  })
  afterAll(async () => {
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

  test("a deleted team takes its orders and nobody else's", async () => {
    const [gone, stays] = [maker(), maker()]

    for (const bot of [gone, stays])
      await proposeImage(imageWorld(bot, stores()).deps, bot, turn(), input)
    for (const { eraseTeam } of IMAGES_TEAM_DATA) await eraseTeam?.(gone.teamId)
    expect(await imageOrderCollection().countDocuments({ teamId: gone.teamId })).toBe(0)
    expect(await imageOrderCollection().countDocuments({ teamId: stays.teamId })).toBe(1)
  })
})
