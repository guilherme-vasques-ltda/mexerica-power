import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { inboxContacts, inboxes, inboxMessages, mongoInbox } from '@/mexerica/whatsapp/inbox'
import {
  findTranscriptTarget,
  openTranscript,
  writeTranscript,
} from '@/mexerica/whatsapp/inbox-transcript'
import { whatsappNumberCollection } from '@/mexerica/whatsapp/numbers'
import { sessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

import { botTranscriptionSettings, saveBotTranscriptionSettings } from './bot-settings'
import {
  advanceJob,
  claimJob,
  dropBotJobs,
  enqueueJob,
  finishJob,
  jobId,
  openJob,
  transcriptionJobs,
} from './jobs'

import type { NewJob } from './jobs'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const bot = `test_${run}_t`
const keys = sessionSealKeys(randomBytes(32).toString('hex'))
const CHAT = '5511987654321@s.whatsapp.net'
const now = new Date()

const newJob = (over: Partial<NewJob> = {}): NewJob => ({
  botId: bot,
  teamId: 'team_1',
  ownerId: 'owner_1',
  generation: 3,
  type: 'audio',
  seconds: 10,
  bytes: 1000,
  chat: CHAT,
  waId: `WA${randomBytes(4).toString('hex')}`,
  ...over,
})

describe.skipIf(!mongoEnabled)('transcription queue and transcript with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionJobs().deleteMany({ botId: bot })
    await inboxes().deleteMany({ botId: bot })
    await inboxMessages().deleteMany({ botId: bot })
    await inboxContacts().deleteMany({ botId: bot })
    await whatsappNumberCollection().deleteOne({ _id: bot })
    await closeDb()
  })

  test('a message is queued once, with its chat sealed at rest', async () => {
    const job = newJob()

    expect(await enqueueJob(keys, job, now)).toBe(true)
    expect(await enqueueJob(keys, job, now)).toBe(false)
    const stored = await transcriptionJobs().findOne({ _id: jobId(bot, CHAT, job.waId) })

    expect(JSON.stringify(stored)).not.toContain('5511987654321')
    expect(openJob(keys, stored!)).toEqual({ chat: CHAT, waId: job.waId })
    expect(openJob(sessionSealKeys(randomBytes(32).toString('hex')), stored!)).toBeNull()
    expect(stored!.expiresAt.getTime()).toBeGreaterThan(now.getTime())
    await transcriptionJobs().deleteMany({ botId: bot })
  })

  test('a claimed record is held by one worker, and only it advances or finishes it', async () => {
    await enqueueJob(keys, newJob(), now)
    const first = await claimJob(now, 'w1', 60_000)

    expect(first?.leaseBy).toBe('w1')
    expect(await claimJob(now, 'w2', 60_000)).toBeNull()
    expect(await advanceJob({ ...first!, leaseBy: 'w2' }, { attempts: 1 }, now)).toBe(false)
    expect(await advanceJob(first!, { step: 'uploaded', uploadKey: 'in/x' }, now)).toBe(true)
    const again = await claimJob(now, 'w2', 60_000)

    expect(again).toMatchObject({ step: 'uploaded', uploadKey: 'in/x', leaseBy: 'w2' })
    await finishJob({ ...again!, leaseBy: 'w1' })
    expect(await transcriptionJobs().countDocuments({ botId: bot })).toBe(1)
    await finishJob(again!)
    expect(await transcriptionJobs().countDocuments({ botId: bot })).toBe(0)
  })

  test('turning one kind off drops only that kind', async () => {
    await enqueueJob(keys, newJob(), now)
    await enqueueJob(keys, newJob({ type: 'video' }), now)
    await dropBotJobs(bot, ['video'])
    expect(
      (await transcriptionJobs().find({ botId: bot }).toArray()).map((job) => job.type),
    ).toEqual(['audio'])
    await dropBotJobs(bot)
    expect(await transcriptionJobs().countDocuments({ botId: bot })).toBe(0)
  })

  test('the transcript lands sealed on the message and opens only as that message', async () => {
    const inbox = mongoInbox(() => keys)
    const waId = `WA${randomBytes(4).toString('hex')}`

    await inbox.receive(
      bot,
      {
        id: waId,
        chat: CHAT,
        sender: CHAT,
        fromMe: false,
        group: false,
        kind: 'other',
        timestamp: Math.floor(now.getTime() / 1000),
      },
      now,
      { generation: 3 },
    )
    expect(await findTranscriptTarget(keys, bot, CHAT, 'missing')).toBeNull()
    const target = await findTranscriptTarget(keys, bot, CHAT, waId)

    expect(target).toMatchObject({ botId: bot, waId, marked: false })
    expect(
      await writeTranscript(
        keys,
        target!,
        { type: 'audio', seconds: 42 },
        { state: 'done', language: 'pt', text: 'texto da Maria' },
        now,
      ),
    ).toBe(true)
    const stored = await inboxMessages().findOne({ botId: bot, waId })
    const field = stored as unknown as { transcript: never; media: unknown }

    expect(JSON.stringify(stored)).not.toContain('texto da Maria')
    expect(field.media).toEqual({ type: 'audio', seconds: 42 })
    expect(openTranscript(keys, bot, target!.contactId, waId, field.transcript)).toBe(
      'texto da Maria',
    )
    expect(openTranscript(keys, bot, target!.contactId, 'other', field.transcript)).toBeNull()

    await inboxMessages().deleteOne({ botId: bot, waId })
    expect(
      await writeTranscript(keys, target!, { type: 'audio', seconds: 42 }, { state: 'off' }, now),
    ).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot, waId })).toBe(0)
  })

  test('the choice is saved beside the settings, one value at a time', async () => {
    await whatsappNumberCollection().insertOne({
      _id: bot,
      teamId: 'team_1',
      ownerId: 'owner_1',
      state: 'connected',
      maskedNumber: null,
      pairedAt: null,
      pairingUntil: null,
      settings: { power: 'view' },
      risk: null,
      generation: 3,
      updatedAt: now,
    } as never)
    expect(await botTranscriptionSettings(bot)).toEqual({
      audio: false,
      video: false,
      contacts: 'marked',
    })
    await saveBotTranscriptionSettings(bot, { audio: true })
    await saveBotTranscriptionSettings(bot, { contacts: 'all' })
    expect(await botTranscriptionSettings(bot)).toEqual({
      audio: true,
      video: false,
      contacts: 'all',
    })
    expect((await whatsappNumberCollection().findOne({ _id: bot }))?.settings).toEqual({
      power: 'view',
    })
    expect(await saveBotTranscriptionSettings('missing_bot', { audio: true })).toBeNull()
  })
})
