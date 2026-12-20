import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { voiceCapabilities } from './capabilities'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps, READ_ALOUD_KEPT } from './test-doubles'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

const person = new ObjectId().toHexString()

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
  dictationProviders: ['openai', 'google', 'xai'],
}
const lastDay = new Date('2027-01-05T23:59:59Z')
const shutdown = new Date('2027-01-06T00:00:00Z')

test('OpenAI reads aloud until the day it shuts its speech models down, then leaves the offer', () => {
  expect(voiceCapabilities(on, READ_ALOUD_KEPT, lastDay)).toMatchObject({
    tts: ['openai', 'google', 'xai', 'elevenlabs'],
    speechVoices: ['openai', 'google', 'xai', 'elevenlabs'],
  })
  expect(voiceCapabilities(on, READ_ALOUD_KEPT, shutdown)).toMatchObject({
    keys: ['openai', 'google', 'xai', 'elevenlabs'],
    tts: ['google', 'xai', 'elevenlabs'],
    speechVoices: ['google', 'xai', 'elevenlabs'],
    stt: ['openai', 'google', 'xai'],
  })
})

function harness(now: Date) {
  const calls: string[] = []
  const deps = memoryDeps({
    now: () => now,
    upstream: (input) => {
      calls.push(input)

      return Promise.resolve(
        new Response(new Uint8Array([0xff, 0xfb, 1]), {
          headers: { 'Content-Type': 'audio/mpeg' },
        }),
      )
    },
  })
  const app = createMexericaVoiceRoutes(on, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  void deps.store.put({
    userId: person,
    provider: 'openai',
    secret: deps.sealer.seal('fixture-key'),
    revision: 'r1',
    last4: '-key',
    status: 'ok',
    checkedAt: now,
    updatedAt: now,
  })

  return { calls, send }
}

test('from that day a reading or a choice for OpenAI is refused without calling it', async () => {
  const before = harness(lastDay)

  expect((await before.send('POST', '/speech', { provider: 'openai', text: 'Oi' })).status).toBe(
    200,
  )
  expect(before.calls).toHaveLength(1)

  const after = harness(shutdown)
  const read = await after.send('POST', '/speech', { provider: 'openai', text: 'Oi' })

  expect(read.status).toBe(404)
  expect(((await read.json()) as { error: { code: string } }).error.code).toBe('not_found')
  expect((await after.send('PUT', '/speech/voices/openai', { voice: 'cedar' })).status).toBe(404)
  const offered = (await (await after.send('GET', '/speech/voices')).json()) as {
    voices: Record<string, unknown>
  }

  expect(Object.keys(offered.voices)).toEqual(['google', 'xai'])
  expect(after.calls).toEqual([])
})
