import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { inboxContacts, inboxes, inboxMessages, mongoInbox } from '@/mexerica/whatsapp/inbox'
import { FEATURE_TEAM_DATA } from '@/mexerica/team-data/feature-data'
import { parseCursor } from '@/mexerica/whatsapp/inbox-docs'
import { rekeyInbox } from '@/mexerica/whatsapp/inbox-life'
import {
  findTranscriptTarget,
  openTranscript,
  PAGE_TRANSCRIPT_CHARS,
  transcriptView,
  writeTranscript,
} from '@/mexerica/whatsapp/inbox-transcript'
import { whatsappNumberCollection } from '@/mexerica/whatsapp/numbers'
import { sessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

import {
  botChoice,
  botTranscriptionSettings,
  markSynced,
  saveBotTranscriptionSettings,
  unconfirmBot,
  unconfirmOwnerBots,
  unsyncedBots,
} from './bot-settings'
import {
  checkpointJob,
  claimJob,
  endBotJobs,
  enqueueJob,
  finishJob,
  jobId,
  openJob,
  releaseJob,
  transcriptionJobs,
  transcriptJustAsked,
} from './jobs'

import type { NewJob } from './jobs'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const bot = `test_${run}_t`
const KEY_HEX = randomBytes(32).toString('hex')
const NEXT_KEY = randomBytes(32).toString('hex')
const keys = sessionSealKeys(KEY_HEX)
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

  test('each claim holds the record under its own lease, and only that one moves it', async () => {
    await enqueueJob(keys, newJob(), now)
    const first = await claimJob(now, 60_000)

    expect(first?.leaseBy).toBeString()
    expect(await claimJob(now, 60_000)).toBeNull()
    expect(await checkpointJob({ ...first!, leaseBy: 'other' }, { step: 'uploading' }, now)).toBe(
      false,
    )
    expect(await checkpointJob(first!, { step: 'uploading', uploadKey: 'in/x' }, now)).toBe(true)
    expect(await releaseJob(first!, { step: 'uploaded' }, now, now)).toBe(true)
    const second = await claimJob(now, 60_000)

    expect(second).toMatchObject({ step: 'uploaded', uploadKey: 'in/x' })
    expect(second!.leaseBy).not.toBe(first!.leaseBy)
    expect([first!.claims, second!.claims]).toEqual([1, 2])
    // The first worker comes back late: its lease is gone, it can neither save nor remove.
    expect(await checkpointJob(first!, { step: 'creating' }, now)).toBe(false)
    expect(await finishJob(first!, now)).toBe(false)
    // Its own lease, once over, is not enough either.
    const after = new Date(now.getTime() + 61_000)

    expect(await checkpointJob(second!, { step: 'creating' }, after)).toBe(false)
    expect(await finishJob(second!, now)).toBe(true)
    expect(await transcriptionJobs().countDocuments({ botId: bot })).toBe(0)
  })

  test('an owner whose file is on its way is passed over; the next owner is not', async () => {
    const mine = newJob()

    await enqueueJob(keys, mine, new Date(now.getTime() - 1000))
    await enqueueJob(keys, newJob({ ownerId: 'other-owner' }), now)
    const next = await claimJob(now, 60_000, { skipOwners: [mine.ownerId] })

    expect(next?.ownerId).toBe('other-owner')
    expect(await claimJob(now, 60_000, { skipOwners: [mine.ownerId] })).toBeNull()
    expect((await claimJob(now, 60_000))?.ownerId).toBe(mine.ownerId)
    await transcriptionJobs().deleteMany({ botId: bot })
  })

  test('turning one kind off makes only that kind due, for the worker to end it', async () => {
    const later = new Date(now.getTime() + 60_000)

    await enqueueJob(keys, newJob({ choiceRev: 1 }), later)
    await enqueueJob(keys, newJob({ type: 'video', choiceRev: 1 }), later)
    // Let in after the kind was turned on again (revision 3, past the off at 2): not cancelled,
    // whatever the clocks say.
    await enqueueJob(keys, newJob({ type: 'video', choiceRev: 3 }), later)
    await endBotJobs(bot, ['video'], 2)
    // Even with no upload host, the cancelled record is taken, to end it.
    const due = await claimJob(now, 60_000, { onlyCancelled: true })

    expect(due).toMatchObject({ type: 'video', cancelled: true })
    expect(await claimJob(now, 60_000)).toBeNull()
    // Cancelled: no step that sends anything can be saved, only the result.
    expect(await checkpointJob(due!, { step: 'uploading', uploadKey: 'in/x' }, now)).toBe(false)
    expect(await checkpointJob(due!, { step: 'writing', ending: 'done' }, now)).toBe(false)
    expect(await finishJob(due!, now, 'done')).toBe(false)
    expect(await checkpointJob(due!, { step: 'writing', ending: 'off' }, now)).toBe(true)
    expect(await finishJob(due!, now, 'off')).toBe(true)
    expect(await transcriptionJobs().countDocuments({ botId: bot, cancelled: true })).toBe(0)
    expect(await transcriptionJobs().countDocuments({ botId: bot, type: 'video' })).toBe(1)
    await transcriptionJobs().deleteMany({ botId: bot })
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
    // The bot's tool and the owner's app read it with the message, the text only once done.
    const read = async () =>
      (await inbox.messages(bot, target!.contactId.toHexString()))?.messages.find(
        (m) => m.text === null && m.media,
      )

    expect(await read()).toMatchObject({
      kind: 'other',
      media: { type: 'audio', seconds: 42 },
      transcript: { state: 'done', language: 'pt', text: 'texto da Maria' },
    })
    const view = (k: typeof keys, doc: Parameters<typeof transcriptView>[3]) =>
      transcriptView(k, bot, target!.contactId, doc)

    expect(view(sessionSealKeys(NEXT_KEY), stored!)).toEqual({
      media: { type: 'audio', seconds: 42 },
      transcript: { state: 'failed', language: null },
    })
    expect(
      view(keys, { waId, media: stored!.media, transcript: { state: 'pending', at: now } }),
    ).toEqual({
      media: { type: 'audio', seconds: 42 },
      transcript: { state: 'pending', language: null },
    })
    expect(view(keys, { waId })).toEqual({})
    expect(
      await writeTranscript(
        keys,
        target!,
        { type: 'audio', seconds: 42 },
        { state: 'pending' },
        now,
        { onlyIfAbsent: true },
      ),
    ).toBe(false)
    const kept = (await inboxMessages().findOne({ botId: bot, waId })) as unknown as {
      transcript: { state: string }
    }

    expect(kept.transcript.state).toBe('done')

    // A worker whose claim was taken over writes nothing over the newer one's result.
    expect(
      await writeTranscript(keys, target!, { type: 'audio', seconds: 42 }, { state: 'off' }, now, {
        fence: 2,
      }),
    ).toBe(true)
    expect(
      await writeTranscript(
        keys,
        target!,
        { type: 'audio', seconds: 42 },
        { state: 'done', text: 'atrasado' },
        now,
        { fence: 1 },
      ),
    ).toBe(false)
    const fenced = (await inboxMessages().findOne({ botId: bot, waId })) as unknown as {
      transcript: { state: string; sealed?: unknown }
    }

    expect(fenced.transcript).toMatchObject({ state: 'off', fence: 2 })
    expect(fenced.transcript.sealed).toBeUndefined()
    await writeTranscript(
      keys,
      target!,
      { type: 'audio', seconds: 42 },
      { state: 'done', language: 'pt', text: 'texto da Maria' },
      now,
      { fence: 2 },
    )

    // After a key rotation the transcript opens with the new key alone.
    const rotated = sessionSealKeys(NEXT_KEY, KEY_HEX)

    await rekeyInbox(rotated, bot)
    const moved = (await inboxMessages().findOne({ botId: bot, waId })) as unknown as {
      transcript: never
    }

    expect(
      openTranscript(sessionSealKeys(NEXT_KEY), bot, target!.contactId, waId, moved.transcript),
    ).toBe('texto da Maria')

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
    expect(await botChoice(bot)).toMatchObject({ rev: 2, synced: 0 })
    expect(await unsyncedBots()).toContain(bot)
    // A confirmation of an older revision does not count.
    await markSynced(bot, 1)
    expect(await botChoice(bot)).toMatchObject({ rev: 2, synced: 0 })
    await markSynced(bot, 2)
    expect(await botChoice(bot)).toMatchObject({ rev: 2, synced: 2 })
    expect(await unsyncedBots()).not.toContain(bot)
    // A reopened socket forgets the confirmation until the bridge confirms again.
    await unconfirmBot(bot)
    expect(await unsyncedBots()).toContain(bot)
    await markSynced(bot, 2)
    expect(await unsyncedBots()).not.toContain(bot)
    // A key saved or removed sends every chosen bot of the owner again.
    await unconfirmOwnerBots('owner_1')
    expect(await unsyncedBots()).toContain(bot)
    // A new revision: a sync that read the old key can no longer be confirmed.
    expect(await botChoice(bot)).toMatchObject({ rev: 3 })
    await markSynced(bot, 2)
    expect(await unsyncedBots()).toContain(bot)
    // Turning a kind off records that revision, kept when it is turned on again.
    expect((await saveBotTranscriptionSettings(bot, { audio: false }))?.off).toEqual({ audio: 4 })
    await saveBotTranscriptionSettings(bot, { audio: true })
    expect(await botChoice(bot)).toMatchObject({ rev: 5, off: { audio: 4 } })
    // The sweep pages by id: a page after this number leaves it out.
    expect(await unsyncedBots(bot)).not.toContain(bot)
  })

  test.if(mongoEnabled)(
    'a team erasure finds its queue whatever the case of the team id',
    async () => {
      const entry = FEATURE_TEAM_DATA.find((e) => e.collection === 'mexerica_transcription_jobs')
      const kept = newJob({ teamId: `other_${run}` })

      await enqueueJob(keys, newJob({ teamId: `Team_${run}` }), now)
      await enqueueJob(keys, kept, now)
      await entry!.eraseTeam!(`team_${run}`)
      expect(await transcriptionJobs().countDocuments({ teamId: `Team_${run}` })).toBe(0)
      expect(await transcriptionJobs().countDocuments({ teamId: kept.teamId })).toBe(1)
    },
  )

  test.if(mongoEnabled)('a wake waits only for a transcript asked under a minute ago', async () => {
    const asked = newJob({ botId: `${bot}_wait` })

    expect(await transcriptJustAsked(asked.botId, now)).toBe(false)
    await enqueueJob(keys, asked, now)
    expect(await transcriptJustAsked(asked.botId, new Date(now.getTime() + 30_000))).toBe(true)
    expect(await transcriptJustAsked(asked.botId, new Date(now.getTime() + 61_000))).toBe(false)
    expect(await transcriptJustAsked(`${bot}_other`, now)).toBe(false)
    await endBotJobs(asked.botId, ['audio'], 1)
    expect(await transcriptJustAsked(asked.botId, now)).toBe(false)
    await transcriptionJobs().deleteMany({ botId: asked.botId })
  })

  test.if(mongoEnabled)(
    'long transcripts come in pages within the budget, each text whole once',
    async () => {
      const pageBot = `${bot}_page`
      const inbox = mongoInbox(() => keys)
      const textOf = (n: number, seed: number) =>
        Array.from({ length: n }, (_, i) => String.fromCharCode(97 + ((i * 7 + seed) % 26))).join(
          '',
        )
      const sizes = [150_000, 30_000, 0, 70_000, 10]
      const written = new Map<string, string>()

      for (const [index, size] of sizes.entries()) {
        const waId = `PG${index}${run}`
        const sent = new Date(now.getTime() - index * 60_000)

        await inbox.receive(
          pageBot,
          {
            id: waId,
            chat: CHAT,
            sender: CHAT,
            fromMe: false,
            group: false,
            kind: 'other',
            timestamp: Math.floor(sent.getTime() / 1000),
          },
          sent,
          { generation: 3 },
        )
        const target = await findTranscriptTarget(keys, pageBot, CHAT, waId)
        const text = textOf(size, index)

        await writeTranscript(
          keys,
          target!,
          { type: 'audio', seconds: 60 },
          size ? { state: 'done', language: 'pt', text } : { state: 'pending' },
          now,
        )
        if (size) written.set(waId, text)
      }
      const contactId = (await findTranscriptTarget(keys, pageBot, CHAT, `PG0${run}`))!.contactId
      const read = new Map<string, string>()
      const order: string[] = []
      let cursor: string | null | undefined
      let pages = 0

      do {
        const page = await inbox.messages(
          pageBot,
          contactId.toHexString(),
          parseCursor(cursor ?? undefined),
        )
        let used = 0

        for (const m of page!.messages) {
          const t = m.transcript

          used += t?.text?.length ?? 0
          if (t?.text === undefined) continue
          expect(t.from ?? 0).toBe(read.get(m.id)?.length ?? 0)
          read.set(m.id, (read.get(m.id) ?? '') + t.text)
          if (!t.from) order.push(m.id)
        }
        expect(used).toBeLessThanOrEqual(PAGE_TRANSCRIPT_CHARS)
        cursor = page!.next
        pages++
      } while (cursor && pages < 20)
      const stored = await inboxMessages()
        .find({ botId: pageBot }, { projection: { _id: 1, waId: 1 } })
        .toArray()
      const idOf = new Map(stored.map((m) => [m.waId, m._id.toHexString()]))

      expect(pages).toBe(5)
      expect(order).toHaveLength(written.size)
      for (const [waId, text] of written) expect(read.get(idOf.get(waId)!)).toBe(text)
      await inboxMessages().deleteMany({ botId: pageBot })
      await inboxContacts().deleteMany({ botId: pageBot })
      await inboxes().deleteMany({ botId: pageBot })
    },
  )
})
