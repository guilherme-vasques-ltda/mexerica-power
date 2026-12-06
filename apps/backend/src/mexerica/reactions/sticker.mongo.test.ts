// The turn's sticker against a real server. Runs when TEST_MONGODB_URI is set, with
// MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { STICKER_REFUSALS, STICKER_TOOL, stickerToolModule, takeTurnSticker } from './sticker'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const OWNER = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const now = new Date()
const ctx = (turnKey: string) =>
  ({ userId: OWNER, teamId: 't', sessionId: BOT, locale: 'pt', turnKey }) as PreviewToolContext
const on = () => true
const take = (turn: Parameters<typeof takeTurnSticker>[0]) => takeTurnSticker(turn, on)
const send = (turnKey: string, mood: string) =>
  stickerToolModule().handlers(ctx(turnKey))[STICKER_TOOL]!({ label: 'Figurinha', mood })
const text = (result: unknown) =>
  (result as { content: { text: string }[] }).content.map((item) => item.text).join('')

describe.skipIf(!process.env.TEST_MONGODB_URI)('the turn’s sticker on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      sessionId: BOT,
      userId: OWNER,
      avatar: 'base',
      createdAt: now,
      updatedAt: now,
    } as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: BOT })
    await closeDb()
  })

  test('one per turn, taken once by the reply of that same turn', async () => {
    expect(text(await send('t1', 'comemorar'))).toContain('🎉')
    expect(text(await send('t1', 'uau'))).toBe(STICKER_REFUSALS.again)
    expect(await take({ sessionId: BOT, turnKey: 'other' })).toEqual([])
    expect(await take({ sessionId: BOT, turnKey: 't1' })).toEqual([
      { type: 'text', text: '🎉' },
      { type: 'data-sticker', data: { art: 'base', mood: 'comemorar' } },
    ])
    expect(await take({ sessionId: BOT, turnKey: 't1' })).toEqual([])
    expect(
      await agentConversations().findOne({ sessionId: BOT, mexericaSticker: { $exists: true } }),
    ).toBeNull()
  })

  test('a new turn replaces a sticker a dead turn left behind', async () => {
    await send('dead', 'pensando')
    await send('t2', 'acenar')
    expect(await take({ sessionId: BOT, turnKey: 'dead' })).toEqual([])
    expect(await take({ sessionId: BOT, turnKey: 't2' })).toHaveLength(2)
  })

  test('with the server flag off, the reply gets nothing', async () => {
    await send('t4', 'uau')
    expect(await takeTurnSticker({ sessionId: BOT, turnKey: 't4' }, () => false)).toEqual([])
    expect(await take({ sessionId: BOT, turnKey: 't4' })).toHaveLength(2)
  })

  test('a turn a channel woke shows none, and clears it', async () => {
    await send('t3', 'uau')
    expect(await take({ sessionId: BOT, turnKey: 't3', channelIds: ['room'] })).toEqual([])
    expect(await take({ sessionId: BOT, turnKey: 't3' })).toEqual([])
  })
})
