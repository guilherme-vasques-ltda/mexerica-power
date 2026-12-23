// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { claimJob, enqueueJob, transcriptionJobs } from '@/mexerica/transcription/jobs'
import { mongoJobQueue, workJob } from '@/mexerica/transcription/worker'

import { hostInboxNoticeStore } from './host-inbox'
import { hostMediaBridge, hostTranscriptWriter, noticeTarget } from './host-media'
import { inboxContacts, inboxes, inboxMessages } from './inbox-docs'
import { sessionSealKeys } from './session-crypto'

import type { WhatsappNumber } from './numbers'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const keys = sessionSealKeys(randomBytes(32).toString('hex'))
const chatKey = 'b'.repeat(64)
const now = new Date()
const API = 'https://api.example.test'
const SIGNED = `https://uploads.example.test/in/abc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE000000%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261205T000000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=${'a'.repeat(64)}`
const media = { type: 'audio' as const, seconds: 4 }
const bots: string[] = []

/** A bot whose computer keeps texts; `away` turns the computer off. */
async function linked() {
  const botId = `test_hostmedia_${run}_${bots.length}`

  bots.push(botId)
  const number = {
    botId,
    teamId: 'team1',
    ownerId: 'owner1',
    state: 'connected',
    settings: {},
    generation: 1,
  } as unknown as WhatsappNumber
  const computer = { texts: new Map<string, string>(), calls: [] as string[], away: false }
  const link = hostMediaBridge({
    features: new Set(['media.revision', 'media.staged', 'inbox.transcript']),
    request: async (method, params) => {
      const p = params as { chatKey?: string; id: string; text: string | null }

      computer.calls.push(method)
      if (method === 'media.fetch') {
        if (p.chatKey !== chatKey) throw Object.assign(new Error('no'), { code: 'unknown_chat' })

        return { token: 't1', bytes: 5 }
      }
      if (method === 'inbox.keepTranscript') {
        if (p.id === 'GONE') throw Object.assign(new Error('no'), { code: 'unknown_message' })
        if (p.id === 'NO_CHAT') throw Object.assign(new Error('no'), { code: 'unknown_chat' })
        if (p.text === null) computer.texts.delete(p.id)
        else computer.texts.set(p.id, p.text)
      }

      return { bytes: 5 }
    },
  })
  const deps = {
    numbers: { get: async () => number },
    bridge: async () => (computer.away ? null : link),
  }
  const store = hostInboxNoticeStore(async (_bot, _key, ids) =>
    computer.away
      ? new Map()
      : new Map(
          ids.map((id) => {
            const transcript = computer.texts.get(id)

            return [id, { senderName: 'Ana', ...(transcript ? { transcript } : {}) }]
          }),
        ),
  )
  const receive = (id: string) =>
    store.receiveNotice(
      botId,
      {
        account: botId,
        generation: 1,
        id,
        chatKey,
        fromMe: false,
        group: false,
        kind: 'other',
        media,
        timestamp: Math.floor(now.getTime() / 1000) - 5,
      },
      now,
      { generation: 1 },
    )
  const shown = async () => {
    const [contact] = (await store.contacts(botId)).contacts

    return (await store.messages(botId, contact!.id))!.messages
  }

  return { botId, number, computer, deps, store, receive, shown }
}

describe.skipIf(!mongoEnabled)('transcripts of the bot computer with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await inboxes().deleteMany({ botId: { $in: bots } })
    await inboxMessages().deleteMany({ botId: { $in: bots } })
    await inboxContacts().deleteMany({ botId: { $in: bots } })
    await transcriptionJobs().deleteMany({ botId: { $in: bots } })
    await closeDb()
  })

  test('a queued audio is sent, transcribed and its text kept only on the computer', async () => {
    const bot = await linked()
    const asked: string[] = []
    const answers = [
      { data: { uploadUrl: SIGNED, uploadKey: 'in/abc' } },
      { data: { id: 't-1', status: 'done', text: 'bom dia', language: 'pt' } },
    ]

    expect(await bot.receive('A1')).toBe(true)
    await enqueueJob(
      keys,
      {
        ...{ botId: bot.botId, teamId: 'team1', ownerId: 'owner1', generation: 1, choiceRev: 1 },
        ...{ type: 'audio', seconds: 4, bytes: 5, chat: chatKey, waId: 'A1' },
      },
      new Date(0),
    )
    // Due before anything else, so this claim is the record above.
    await transcriptionJobs().updateOne(
      { botId: bot.botId },
      { $set: { createdAt: now, expiresAt: new Date(now.getTime() + 60_000) } },
    )
    const job = await claimJob(now, 60_000)

    expect(job?.botId).toBe(bot.botId)
    await workJob(
      {
        settings: () => ({
          enabled: true,
          managedKey: undefined,
          freeMinutes: 0,
          overageUsdPerHour: null,
          maxFileMinutes: 60,
          maxFileBytes: 1024,
          alertMinutes: null,
          apiUrl: API,
          uploadHosts: ['uploads.example.test'],
        }),
        keys: () => keys,
        numbers: bot.deps.numbers,
        choice: async () => ({
          settings: { audio: true, video: false, contacts: 'all' },
          rev: 1,
          synced: 1,
          off: {},
        }),
        ownerKey: async () => ({ key: 'own-key', revision: 'r1' }),
        bridge: bot.deps.bridge,
        target: noticeTarget,
        write: hostTranscriptWriter(bot.deps),
        queue: mongoJobQueue,
        usage: {
          reserve: async () => true,
          settle: async () => undefined,
          releaseStale: async () => 0,
        },
        upstream: async (url) => {
          asked.push(url)

          return Response.json(answers.shift())
        },
      },
      job!,
    )

    expect(asked).toHaveLength(2)
    expect(bot.computer.calls).toEqual(['media.fetch', 'media.put', 'inbox.keepTranscript'])
    expect(bot.computer.texts.get('A1')).toBe('bom dia')
    const doc = await inboxMessages().findOne({ botId: bot.botId, waId: 'A1' })

    expect(doc?.transcript).toMatchObject({ state: 'done', language: 'pt' })
    expect(doc?.transcript).not.toHaveProperty('sealed')
    expect(await transcriptionJobs().countDocuments({ botId: bot.botId })).toBe(0)
    expect(await bot.shown()).toMatchObject([
      { media, transcript: { state: 'done', language: 'pt', text: 'bom dia' } },
    ])
    // With the computer off the text is simply not there; nothing reads as failed.
    bot.computer.away = true
    const [offline] = await bot.shown()

    expect(offline?.media).toEqual(media)
    expect(offline).not.toHaveProperty('transcript')
  })

  test('a file the bot sent shows as media, with no text of its own', async () => {
    const bot = await linked()

    await bot.receive('A1')
    const [contact] = (await bot.store.contacts(bot.botId)).contacts
    const sent = { id: 'S1', text: '', media: { type: 'image' as const, seconds: 0 }, at: now }

    expect(
      await bot.store.keepSent(bot.botId, contact!.id, { ...sent, stillLive: async () => true }),
    ).toBe(true)
    const [shown] = await bot.shown()

    expect(shown).toMatchObject({ fromMe: true, by: 'bot', text: null, media: sent.media })
  })

  test('a computer that is away is waited for, then the transcript ends as failed', async () => {
    const bot = await linked()

    await bot.receive('A1')
    const target = (await noticeTarget(bot.botId, chatKey, 'A1'))!
    const done = { state: 'done' as const, language: 'pt', text: 'oi' }
    const write = hostTranscriptWriter(bot.deps)

    expect(target.marked).toBe(false)
    bot.computer.away = true
    await expect(write(target, media, done, { since: now })).rejects.toMatchObject({
      code: 'bridge_unavailable',
    })
    // A state without text needs no computer.
    expect(await write(target, media, { state: 'pending' })).toBe(true)
    const since = new Date(Date.now() - 2 * 60 * 60_000)

    expect(await write(target, media, done, { since })).toBe(true)
    expect(await bot.shown()).toMatchObject([{ transcript: { state: 'failed', language: null } }])
  })

  test('a message gone from the computer fails, and off forgets the text there', async () => {
    const bot = await linked()

    await bot.receive('GONE')
    await bot.receive('NO_CHAT')
    await bot.receive('A1')
    const write = hostTranscriptWriter(bot.deps)
    const gone = (await noticeTarget(bot.botId, chatKey, 'GONE'))!
    const noChat = (await noticeTarget(bot.botId, chatKey, 'NO_CHAT'))!
    const kept = (await noticeTarget(bot.botId, chatKey, 'A1'))!

    await write(gone, media, { state: 'done', text: 'x' })
    await write(noChat, media, { state: 'done', text: 'x' })
    await write(kept, media, { state: 'done', text: 'x' })
    expect(bot.computer.texts.size).toBe(1)
    await write(kept, media, { state: 'off' })
    expect(bot.computer.texts.size).toBe(0)
    const states = new Set((await bot.shown()).map((message) => message.transcript?.state))

    expect(states).toEqual(new Set(['failed', 'off'] as const))
    expect(await bot.store.forgottenTranscripts(bot.botId)).toEqual([])
    expect(await noticeTarget(bot.botId, 'c'.repeat(64), 'A1')).toBeNull()
    expect(await noticeTarget('another_bot', chatKey, 'A1')).toBeNull()
  })

  test('a transcript turned off with the computer away is noted until it is deleted there', async () => {
    const bot = await linked()
    const write = hostTranscriptWriter(bot.deps)
    const noted = { chatKey, waId: 'A1' }

    await bot.receive('A1')
    const target = (await noticeTarget(bot.botId, chatKey, 'A1'))!

    await write(target, media, { state: 'done', text: 'x' })
    bot.computer.away = true
    for (const _ of [1, 2]) expect(await write(target, media, { state: 'off' })).toBe(true)
    expect(await bot.shown()).toMatchObject([{ transcript: { state: 'off' } }])
    expect(await bot.store.forgottenTranscripts(bot.botId)).toEqual([noted])
    await bot.store.transcriptForgottenThere(bot.botId, { ...noted, waId: 'A2' })
    expect(await bot.store.forgottenTranscripts(bot.botId)).toHaveLength(1)
    await bot.store.transcriptForgottenThere(bot.botId, noted)
    expect(await bot.store.forgottenTranscripts(bot.botId)).toEqual([])
  })
})
