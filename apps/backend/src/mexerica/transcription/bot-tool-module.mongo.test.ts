import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { transcriptionToolModule } from './bot-tool-module'
import { transcriptionUsage, usageId } from './store'

import type { BotToolDeps } from './bot-tool-module'
import type { BotTools } from './bot-tools'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const now = new Date('2026-12-06T12:00:00Z')
let count = 0
const person = () => `${run}${String(count++)}`
const SIGNED = `https://uploads.example.test/in/uploads/abc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE000000%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261205T000000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=${'a'.repeat(64)}`
const settings = {
  enabled: true,
  managedKey: 'operator-key',
  apiUrl: 'https://api.example.test',
  uploadHosts: ['uploads.example.test'],
  freeMinutes: 30,
  maxFileMinutes: 10,
  maxFileBytes: 1000,
  alertMinutes: null,
  translation: { freeChars: 100, overageUsdPerMChars: null, maxChars: 50 },
} as unknown as MexericaTranscriptionSettings
const on: BotTools = { transcription: true, translation: true }
const usage = (userId: string) => transcriptionUsage().findOne({ _id: usageId(userId, now) })

/** A provider answering in order, and the calls it got (method, path, key). */
function provider(answers: [number, unknown][]) {
  const calls: string[] = []
  const upstream = (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>

    calls.push(`${init.method ?? 'GET'} ${new URL(url).pathname} ${headers.Authorization ?? '-'}`)
    const [status, body] = answers.shift() ?? [500, null]

    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  }

  return { upstream, calls }
}

function module(
  owner: string,
  ctx: Partial<PreviewToolContext>,
  extra: Partial<BotToolDeps> & { answers?: [number, unknown][]; ownKey?: string } = {},
) {
  const { upstream, calls } = provider(extra.answers ?? [])
  const keyOf = (userId: string) =>
    Promise.resolve(userId === owner ? (extra.ownKey ?? null) : 'talker-key')
  const shared = {
    settings: () => settings,
    ownerKey: keyOf,
    deletionPending: () => Promise.resolve(false),
    upstream,
    now: () => now,
    sleep: () => Promise.resolve(),
  }
  const deps: BotToolDeps = {
    settings: () => settings,
    hasOwnKey: async () => false,
    bot: async (sessionId) =>
      sessionId === 'bot' ? { teamId: 't', sessionId, userId: owner } : null,
    chosen: async () => on,
    translate: { ...shared, ownsTranscript: () => Promise.resolve(true) },
    transcribe: shared,
    media: async () => ({
      size: 100,
      contentType: 'audio/ogg',
      open: async () => new Blob([new Uint8Array(100)]).stream(),
    }),
    ...extra,
  }
  const context = { userId: owner, teamId: 't', sessionId: 'bot', locale: 'en', ...ctx }

  return {
    load: () => transcriptionToolModule(context as PreviewToolContext, deps),
    calls,
    context,
  }
}

const names = async (load: () => ReturnType<typeof transcriptionToolModule>) =>
  ((await load()).definitions as { name: string }[]).map((tool) => tool.name)

describe.skipIf(!mongoEnabled)("the bot's transcription and translation tools", () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionUsage().deleteMany({ userId: { $regex: `^${run}` } })
    await closeDb()
  })

  test('they exist only for a bot, with the switch on and something to pay', async () => {
    const owner = person()

    expect(await names(module(owner, {}).load)).toEqual(['transcribe_media', 'translate_text'])
    expect(await names(module(owner, { sessionId: 'chat' }).load)).toEqual([])
    expect(
      await names(module(owner, {}, { chosen: async () => ({ ...on, translation: false }) }).load),
    ).toEqual(['transcribe_media'])
    expect(
      await names(
        module(owner, {}, { chosen: async () => ({ ...on, transcription: false }) }).load,
      ),
    ).toEqual(['translate_text'])
    expect(
      await names(module(owner, {}, { settings: () => ({ ...settings, enabled: false }) }).load),
    ).toEqual([])
    const unpaid = { settings: () => ({ ...settings, managedKey: undefined }) }

    expect(await names(module(owner, {}, unpaid).load)).toEqual([])
    expect(await names(module(owner, {}, { ...unpaid, hasOwnKey: async () => true }).load)).toEqual(
      ['transcribe_media', 'translate_text'],
    )
    expect(
      await names(
        module(
          owner,
          {},
          { settings: () => ({ ...settings, uploadHosts: [], translation: undefined }) },
        ).load,
      ),
    ).toEqual([])
  })

  test("translate_text bills the bot's owner, never the person talking", async () => {
    const owner = person()
    const done = {
      data: {
        id: 'tr-1',
        status: 'done',
        characters: 3,
        billedCharacters: 3,
        translations: [{ language: 'en', content: 'Hi' }],
        expiresAt: null,
      },
    }
    const { load, calls, context } = module(
      owner,
      { userId: 'someone-else' },
      { answers: [[200, done]] },
    )
    const handler = (await load()).handlers(context as PreviewToolContext).translate_text!
    const result = await handler({ text: 'Olá', source: 'pt', targets: ['en'] })

    expect(result.isError).toBeFalsy()
    expect(JSON.stringify(result)).toContain('Hi')
    expect(calls).toEqual(['POST /v1/translations operator-key'])
    expect(await usage(owner)).toMatchObject({ chars: 3, charsReserved: 0 })
    expect(await usage('someone-else')).toBeNull()
    const full = module(owner, {}, { answers: [] })
    const refused = await (await full.load()).handlers(full.context as PreviewToolContext)
      .translate_text!({ text: 'x'.repeat(50), source: 'pt', targets: ['en', 'es', 'fr'] })

    expect(refused).toMatchObject({ isError: true })
    expect(JSON.stringify(refused)).toContain('translation_quota_exceeded')
  })

  test('translate_text takes only the text given in the turn, never a stored transcript', async () => {
    const owner = person()
    const { load, calls, context } = module(owner, { userId: 'visitor' }, { answers: [] })
    const handler = (await load()).handlers(context as PreviewToolContext).translate_text!
    const result = await handler({ transcriptId: 'tr-owner', targets: ['en'] })

    expect(result).toMatchObject({ isError: true })
    expect(calls).toEqual([])
    expect(await usage(owner)).toBeNull()
  })

  test('transcribe_media sends the file and charges what the provider billed', async () => {
    const owner = person()
    const { load, calls, context } = module(
      owner,
      {},
      {
        answers: [
          [200, { data: { uploadUrl: SIGNED, uploadKey: 'in/uploads/abc' } }],
          [200, null],
          [202, { data: { id: 't-1', status: 'queued' } }],
          [
            200,
            {
              data: { id: 't-1', status: 'done', text: 'olá', language: 'pt', durationSeconds: 61 },
            },
          ],
        ],
      },
    )
    const result = await (await load()).handlers(context as PreviewToolContext).transcribe_media!({
      fileId: 'f1',
    })

    expect(result.isError).toBeFalsy()
    expect(JSON.stringify(result)).toContain('olá')
    expect(calls).toEqual([
      'POST /v1/transcripts/upload operator-key',
      'PUT /in/uploads/abc -',
      'POST /v1/transcripts operator-key',
      'GET /v1/transcripts/t-1 operator-key',
    ])
    expect(await usage(owner)).toMatchObject({ minutes: 2, reserved: 0, holds: {} })
  })

  test('an outcome that cannot be known gives the hold back and charges nothing', async () => {
    const owner = person()
    const { load, context } = module(
      owner,
      {},
      {
        answers: [
          [200, { data: { uploadUrl: SIGNED, uploadKey: 'in/uploads/abc' } }],
          [200, null],
          [202, { data: { id: 't-1', status: 'queued' } }],
          [503, null],
        ],
      },
    )
    const result = await (await load()).handlers(context as PreviewToolContext).transcribe_media!({
      fileId: 'f1',
    })

    expect(JSON.stringify(result)).toContain('transcription_provider_unreachable')
    expect(await usage(owner)).toMatchObject({ minutes: 0, reserved: 0, holds: {} })
  })

  test('a done without its length gives the text, charges nothing and is logged', async () => {
    const owner = person()
    const { load, context } = module(
      owner,
      {},
      {
        answers: [
          [200, { data: { uploadUrl: SIGNED, uploadKey: 'in/uploads/abc' } }],
          [200, null],
          [200, { data: { id: 't-1', status: 'done', text: 'olá', language: 'pt' } }],
        ],
      },
    )
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const result = await (await load()).handlers(context as PreviewToolContext).transcribe_media!({
      fileId: 'f1',
    })
    const lines = warn.mock.calls.map(([line]) => String(line))

    warn.mockRestore()
    expect(result.isError).toBeFalsy()
    expect(JSON.stringify(result)).toContain('olá')
    expect(await usage(owner)).toMatchObject({ minutes: 0, reserved: 0, holds: {} })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('mexerica.transcription.tool_unknown_outcome')
    expect(lines[0]).not.toContain('olá')
  })
})
