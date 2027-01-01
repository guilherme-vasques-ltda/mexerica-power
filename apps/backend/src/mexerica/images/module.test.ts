import { beforeEach, describe, expect, test } from 'bun:test'

import { isMeetingSafeTool } from '@/lib/meetings/restricted-profile'
import { OUTSIDE_TOOLS } from '@/mexerica/berga/autopilot-turn-tools'
import { AFTER_READ } from '@/mexerica/plugins/turn-guard'

import { IMAGE_CARD } from '@/mexerica/turn-cards/kept'

import { IMAGE_TOOL, imageToolModuleWith } from './module'
import { imageWorld, KEY, makerCtx, memoryOrders, memoryUsage, PROMPT } from './test-doubles'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const BOT = { teamId: 'team-1', sessionId: 'bot-1', userId: '64b5f1c2e4b0a1d2c3e4f501' }
let orders = memoryOrders()
let world = imageWorld(BOT)

beforeEach(() => {
  orders = memoryOrders()
  world = imageWorld(BOT, { orders, usage: memoryUsage() })
})

async function use(args: Record<string, unknown>, ctx: PreviewToolContext = makerCtx(BOT)) {
  const module = await imageToolModuleWith(ctx, world.deps)
  const result = (await module.handlers(ctx)[IMAGE_TOOL]?.(args)) as
    { isError?: boolean; content: { text: string }[] } | undefined

  return { error: result?.isError === true, text: result?.content[0]?.text ?? '' }
}
const listed = async (ctx = makerCtx(BOT)) =>
  (await imageToolModuleWith(ctx, world.deps)).definitions.length

describe('the tool is listed', () => {
  test('only with a working key, this Bot let in and the switch on', async () => {
    expect(await listed()).toBe(1)
    world.state.bots = []
    expect(await listed()).toBe(0)
    world.state.bots = [BOT.sessionId]
    world.state.key = { ...world.state.key!, status: 'invalid' }
    expect(await listed()).toBe(0)
    world.state.key = null
    expect(await listed()).toBe(0)
  })

  test('never from the moment its maker asks to delete the account', async () => {
    world.state.leaving = true
    expect(await listed()).toBe(0)
    expect((await use({ prompt: PROMPT })).text).toStartWith('image_not_allowed')
    expect(orders.rows.size).toBe(0)
  })

  test('never switched off, on another Bot or for another person', async () => {
    expect(await listed(makerCtx(BOT, { sessionId: 'bot-2' }))).toBe(0)
    expect(await listed(makerCtx(BOT, { userId: 'someone-else' }))).toBe(0)
    world.state.settings = { ...world.state.settings, enabled: false }
    const off = await imageToolModuleWith(makerCtx(BOT), world.deps)

    expect([off.definitions, off.handlers(makerCtx(BOT))]).toEqual([[], {}])
  })

  test('and reviewed: it reads outside, and no meeting or live call runs it on its own', () => {
    expect(OUTSIDE_TOOLS.has(IMAGE_TOOL)).toBe(true)
    expect(isMeetingSafeTool(IMAGE_TOOL)).toBe(false)
    expect(Object.hasOwn(AFTER_READ, IMAGE_TOOL)).toBe(false)
  })
})

describe('asking for an image', () => {
  test('draws the card and sends nothing; the Bot reads only what it asked for', async () => {
    const { error, text } = await use({ prompt: PROMPT, size: 'landscape' })
    const [order] = [...orders.rows.values()]

    expect(error).toBe(false)
    expect(JSON.parse(text)).toMatchObject({
      status: 'waiting_for_the_person',
      prompt: PROMPT,
      size: 'landscape',
      maxCostUsd: 0.003,
    })
    expect(world.calls).toEqual([])
    expect(world.frames).toEqual([
      {
        type: 'tool-input-available',
        toolCallId: `mexerica-image-order-${order!._id}`,
        toolName: IMAGE_CARD,
        input: { mexericaImageOrder: { orderId: order!._id } },
      },
      {
        type: 'tool-output-available',
        toolCallId: `mexerica-image-order-${order!._id}`,
        output: { orderId: order!._id },
      },
    ])
    for (const hidden of [KEY, order!.digest, order!._id]) expect(text).not.toContain(hidden)
  })

  test.each([
    ['an automation', { turnOrigin: 'trigger' as const, turnHuman: false }],
    ['work passed on', { turnHuman: false }],
    ['another person in the chat', { conversationOwnerUserId: 'someone-else' }],
    ['a turn that ended', { callerTurnKey: 'turn-0' }],
    ['no turn', { turnKey: undefined }],
  ])('is refused for %s', async (_name, overrides) => {
    expect((await use({ prompt: PROMPT }, makerCtx(BOT, overrides))).text).toStartWith(
      'image_owner_only',
    )
    expect(orders.rows.size).toBe(0)
  })

  test("is taken in the maker's own post in their private chat", async () => {
    world.deps.ownerPost = () => Promise.resolve(true)
    const post = makerCtx(BOT, { turnOrigin: 'trigger', turnHuman: false })

    expect((await use({ prompt: PROMPT }, post)).error).toBe(false)
  })

  test('refuses other inputs, a photo included, and a second image in the message', async () => {
    for (const args of [
      {},
      { prompt: ' \u200b ' },
      { prompt: 'x'.repeat(2001) },
      { prompt: PROMPT, size: 'huge' },
      { prompt: PROMPT, num_images: 4 },
      { prompt: PROMPT, image_url: 'https://example.com/a.jpg' },
    ])
      expect((await use(args)).text).toStartWith('image_input_invalid')
    await use({ prompt: PROMPT })
    expect((await use({ prompt: PROMPT })).text).toStartWith('image_one_per_message')
  })

  test('a Bot already running reads why it can no longer ask', async () => {
    const ctx = makerCtx(BOT)
    const { handlers } = await imageToolModuleWith(ctx, world.deps)

    world.state.bots = []
    const refused = (await handlers(ctx)[IMAGE_TOOL]!({ prompt: PROMPT })) as {
      content: { text: string }[]
    }

    expect(refused.content[0]!.text).toStartWith('image_not_allowed')
  })
})
