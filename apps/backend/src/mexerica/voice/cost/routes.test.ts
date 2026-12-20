import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { createMexericaVoiceRoutes } from '../routes'
import { memoryDeps } from '../test-doubles'

import type { UsageRow } from './estimate'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { meterVoiceUse } from '@/mexerica/metering/sources'

const person = new ObjectId().toHexString()
const BOT = 'bot-1'
const TEAM = new ObjectId().toHexString()

useIdentity({
  authenticateToken: (token) =>
    Promise.resolve(
      token === 'fixture-person' ? { user: { id: person }, sessionId: 'fixture-app' } : null,
    ),
})

const on: MexericaVoiceSettings = {
  enabled: true,
  realtime: false,
  tts: true,
  stt: true,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
  cost: true,
}
const KEY = 'fixture-key-0123456789abcdef'

function harness(settings = on, rows: UsageRow[] = [], owner = true, speechUsage?: unknown) {
  const caps = new Map<string, number>()
  const metered: Parameters<typeof meterVoiceUse>[0][] = []
  const asked: { userId: string; botId?: string }[] = []
  const deps = memoryDeps({
    upstream: (input) => {
      if (input.includes('/tts')) {
        return Promise.resolve(
          new Response(new Uint8Array([0xff, 0xfb]), {
            headers: { 'Content-Type': 'audio/mpeg' },
          }),
        )
      }
      if (input.endsWith('/interactions')) {
        return Promise.resolve(
          Response.json({
            steps: [{ content: [{ data: 'AQI=' }] }],
            usage: speechUsage,
          }),
        )
      }

      return Promise.resolve(Response.json({ text: 'oi' }))
    },
    ownedBot: (_c, botId) =>
      Promise.resolve(owner && botId === BOT ? { botId: BOT, teamId: TEAM, userId: person } : null),
    cost: {
      caps: {
        read: (userId) => Promise.resolve(caps.get(userId) ?? null),
        save: (userId, usd) => {
          if (usd === null) caps.delete(userId)
          else caps.set(userId, usd)

          return Promise.resolve()
        },
      },
      usage: (userId, _at, botId) => {
        asked.push({ userId, ...(botId ? { botId } : {}) })

        return Promise.resolve(rows)
      },
    },
    meterVoice: (use) => {
      metered.push(use)

      return Promise.resolve()
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const dictate = (provider: string, seconds?: string) => {
    const form = new FormData()

    form.append('provider', provider)
    if (seconds !== undefined) form.append('seconds', seconds)
    form.append(
      'file',
      new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1])], { type: 'audio/webm' }),
      'd.webm',
    )

    return app.request('/transcription', {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-person' },
      body: form,
    })
  }

  return { caps, metered, asked, send, dictate }
}

test.each([
  [
    { total_input_tokens: 7, total_output_tokens: 25 },
    { chars: 3, inputTokens: 7, outputTokens: 25 },
  ],
  [{ total_input_tokens: 7 }, { chars: 3 }],
  [{ total_input_tokens: -1, total_output_tokens: 25 }, { chars: 3 }],
])('meters only complete Google speech token counts: %j', async (usage, units) => {
  const { send, metered } = harness(on, [], true, usage)

  expect((await send('PUT', '/keys/google', { key: KEY })).ok).toBe(true)
  const response = await send('POST', '/speech', { provider: 'google', text: 'Olá' })

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('audio/wav')
  expect(metered).toHaveLength(1)
  expect(metered[0]?.units).toEqual(units)
})

type Answer = {
  voice: { cost?: number }
  blocks: { live: unknown; transcription: { estimateUsd: number } }
  estimateUsd: number | null
  cap: unknown
  checkedAt: string
  prices: { source: string }[]
  error: { code: string }
}

const read = async (res: Response) => (await res.json()) as Answer

const ten = (
  block: UsageRow['block'],
  provider: string,
  model: string,
  amount: number,
): UsageRow => ({
  block,
  provider,
  model,
  amount,
  uses: 1,
})

test('the offer announces the cost screen only with its switch on', async () => {
  const offered = await read(await harness().send('GET', '/capabilities'))
  const off = await read(await harness({ ...on, cost: false }).send('GET', '/capabilities'))

  expect(offered.voice.cost).toBe(1)
  expect(off.voice.cost).toBeUndefined()
  expect((await harness({ ...on, cost: false }).send('GET', '/cost')).status).toBe(404)
})

test('the month shows measured use times the table, approximate, with no cap by default', async () => {
  const { send, asked } = harness(on, [ten('live', 'openai', 'gpt-live-1.2', 600)])
  const body = await read(await send('GET', '/cost'))

  expect(body.blocks.live).toMatchObject({ seconds: 600, estimateUsd: 0.5, upTo: true })
  expect(body.estimateUsd).toBe(0.5)
  expect(body.cap).toEqual({ usd: null, state: 'none' })
  expect(body.checkedAt).toMatch(/^2026-/)
  expect(body.prices.every((row: { source: string }) => row.source.startsWith('https://'))).toBe(
    true,
  )
  expect(asked).toEqual([{ userId: person }])
})

test('a cap is set, read back with its state, refused when malformed and removed with null', async () => {
  const { send, caps } = harness(on, [ten('live', 'openai', 'gpt-live-1.2', 600)])

  expect((await send('PUT', '/cost/cap', { usd: -1 })).status).toBe(422)
  expect((await send('PUT', '/cost/cap', { usd: 1.234 })).status).toBe(422)
  expect((await send('PUT', '/cost/cap', { usd: 'ten' })).status).toBe(422)
  const near = await read(await send('PUT', '/cost/cap', { usd: 0.6 }))

  expect(near.cap).toEqual({ usd: 0.6, state: 'near' })
  expect(caps.get(person)).toBeCloseTo(0.6)
  const gone = await read(await send('PUT', '/cost/cap', { usd: null }))

  expect(gone.cap).toEqual({ usd: null, state: 'none' })
})

test('below the cap a read-aloud goes out and only its length is kept', async () => {
  const { send, caps, metered } = harness(on, [ten('readAloud', 'xai', 'x', 1000)])

  caps.set(person, 5)
  await send('PUT', '/keys/xai', { key: KEY })
  expect((await send('POST', '/speech', { provider: 'xai', text: 'Olá' })).status).toBe(200)
  expect(metered).toEqual([
    expect.objectContaining({
      service: 'voice-speech',
      provider: 'xai',
      payerUserId: person,
      units: { chars: 3 },
    }),
  ])
  expect(JSON.stringify(metered)).not.toContain('Olá')
})

test('a reached cap refuses new spends with its own code; a cap left unset refuses nothing', async () => {
  const rows = [ten('live', 'openai', 'gpt-live-1.2', 1200)]
  const capped = harness(on, rows)

  capped.caps.set(person, 1)
  await capped.send('PUT', '/keys/xai', { key: KEY })
  for (const answer of [
    await capped.send('POST', '/speech', { provider: 'xai', text: 'Olá' }),
    await capped.dictate('openai', '5'),
    await capped.send('POST', '/relay/calls', {}),
    await capped.send('POST', '/realtime/openai/preview', {}),
  ]) {
    expect(answer.status).toBe(429)
    expect((await read(answer)).error.code).toBe('voice_cost_cap_reached')
  }
  // Reading and seeing are never refused.
  expect((await capped.send('GET', '/cost')).status).toBe(200)
  expect((await capped.send('GET', '/keys')).status).toBe(200)

  const free = harness(on, rows)

  await free.send('PUT', '/keys/xai', { key: KEY })
  expect((await free.send('POST', '/speech', { provider: 'xai', text: 'Olá' })).status).toBe(200)

  const off = harness({ ...on, cost: false }, rows)

  off.caps.set(person, 1)
  await off.send('PUT', '/keys/xai', { key: KEY })
  expect((await off.send('POST', '/speech', { provider: 'xai', text: 'Olá' })).status).toBe(200)
})

test('a dictation keeps the length the app sent, within reason', async () => {
  const h = harness()

  await h.send('PUT', '/keys/openai', { key: KEY })
  expect((await h.dictate('openai', '12.4')).status).toBe(200)
  expect((await h.dictate('openai', '999999')).status).toBe(200)
  expect((await h.dictate('openai')).status).toBe(200)
  expect(h.metered.map((use) => [use.service, use.model, use.units.seconds])).toEqual([
    ['voice-dictation', 'gpt-transcribe', 12],
    ['voice-dictation', 'gpt-transcribe', 1800],
    ['voice-dictation', 'gpt-transcribe', 0],
  ])
})

test("a Bot's use is shown to its maker only", async () => {
  const mine = harness(on, [ten('transcription', 'deepgram', 'nova-3', 60)])
  const body = await read(await mine.send('GET', `/cost/bots/${BOT}?teamId=${TEAM}`))

  expect(body.blocks.transcription.estimateUsd).toBeCloseTo(0.0058)
  expect(mine.asked).toEqual([{ userId: person, botId: BOT }])
  const other = harness(on, [], false)

  expect((await other.send('GET', `/cost/bots/${BOT}?teamId=${TEAM}`)).status).toBe(404)
  expect(other.asked).toEqual([])
})
