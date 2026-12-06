// The turn's sticker against a real server. Runs when TEST_MONGODB_URI is set, with
// MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import {
  STICKER_REFUSALS,
  stickerToolModule,
} from '@/lib/claude-code-preview/preview-tools/sticker'
import { closeDb, connectDb } from '@/lib/db'

import { STICKER_TOOL, withTurnSticker } from './sticker'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { UIMessage } from 'ai'

const OWNER = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const now = new Date()
const MATE = new ObjectId().toHexString()
const ctx = (turnKey: string, userId = OWNER) =>
  ({ userId, teamId: 't', sessionId: BOT, locale: 'pt', turnKey }) as PreviewToolContext
const prefs: Record<string, boolean> = {}
const deps = (enabled = true) => ({
  enabled: () => enabled,
  store: {
    botReactions: (userId: string) => Promise.resolve(prefs[userId] !== false),
    setBotReactions: () => Promise.resolve(),
  },
})
const answer = [{ type: 'text' as const, text: 'Feito.' }]
const take = (turn: { turnKey: string; channelIds?: string[] }, settings = deps()) =>
  withTurnSticker({ sessionId: BOT, ownerUserId: OWNER, ...turn }, answer, settings)
const send = (turnKey: string, mood: string, userId?: string) =>
  stickerToolModule().handlers(ctx(turnKey, userId))[STICKER_TOOL]!({ label: 'Figurinha', mood })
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
    expect(await take({ turnKey: 'other' })).toEqual(answer)
    expect(await take({ turnKey: 't1' })).toEqual([
      { type: 'text', text: 'Feito. 🎉' },
      { type: 'data-sticker', data: { art: 'base', mood: 'comemorar' } },
    ])
    expect(await take({ turnKey: 't1' })).toEqual(answer)
    expect(
      await agentConversations().findOne({ sessionId: BOT, mexericaSticker: { $exists: true } }),
    ).toBeNull()
  })

  test('a turn with no answer, only commentary, gets no sticker, and its mark is still taken', async () => {
    await send('t3', 'acenar')
    const empty = [
      { type: 'text', text: 'Vou ver.', phase: 'commentary' },
    ] as unknown as UIMessage['parts']

    expect(
      await withTurnSticker({ sessionId: BOT, ownerUserId: OWNER, turnKey: 't3' }, empty, deps()),
    ).toEqual(empty)
    expect(
      await agentConversations().findOne({ sessionId: BOT, mexericaSticker: { $exists: true } }),
    ).toBeNull()
  })

  test('a new turn replaces a sticker a dead turn left behind', async () => {
    await send('dead', 'pensando')
    await send('t2', 'acenar')
    expect(await take({ turnKey: 'dead' })).toEqual(answer)
    expect(await take({ turnKey: 't2' })).toHaveLength(2)
  })

  test('with the server flag off, the reply gets nothing', async () => {
    await send('t4', 'uau')
    expect(await take({ turnKey: 't4' }, deps(false))).toEqual(answer)
    expect(await take({ turnKey: 't4' })).toHaveLength(2)
  })

  test('the owner turning reactions off before the reply lands drops it', async () => {
    await send('t5', 'uau')
    prefs[OWNER] = false
    expect(await take({ turnKey: 't5' })).toEqual(answer)
    prefs[OWNER] = true
    expect(await take({ turnKey: 't5' })).toEqual(answer)
  })

  test('the turn’s sender turning reactions off before the reply lands drops it', async () => {
    await send('t6', 'uau', MATE)
    prefs[MATE] = false
    expect(await take({ turnKey: 't6' })).toEqual(answer)
    prefs[MATE] = true
  })

  test('a turn a channel woke shows none, and clears it', async () => {
    await send('t3', 'uau')
    expect(await take({ turnKey: 't3', channelIds: ['room'] })).toEqual(answer)
    expect(await take({ turnKey: 't3' })).toEqual(answer)
  })
})
