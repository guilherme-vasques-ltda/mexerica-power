import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { VOICE_PROVIDERS, voiceCapabilities } from './capabilities'
import { createMexericaVoiceRoutes } from './routes'
import { memoryDeps } from './test-doubles'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

useReservedBoundary(noReservedBots)

const person = () => ({ id: new ObjectId().toHexString() })
const tokens: Record<string, object> = {
  'fixture-session': { user: person(), sessionId: 'fixture-app' },
  'fixture-no-session': { user: person() },
  'fixture-cli-personal': {
    user: person(),
    sessionId: 'fixture-app',
    cliToken: { id: 't1', kind: 'personal' },
  },
  'fixture-cli-agent': {
    user: person(),
    sessionId: 'fixture-app',
    cliToken: { id: 't2', kind: 'agent' },
  },
  'fixture-agent-run': { user: person(), sessionId: 'fixture-app', agentRun: true },
}

useIdentity({
  authenticateToken: (token) => Promise.resolve((tokens[token] ?? null) as never),
})

const off: MexericaVoiceSettings = {
  enabled: false,
  realtime: false,
  tts: false,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}
const on = { ...off, enabled: true }
const consented = new Set<string>()

for (const fixture of Object.values(tokens))
  consented.add((fixture as { user: { id: string } }).user.id)
const read = async (settings: MexericaVoiceSettings, token = 'fixture-session') => {
  const response = await createMexericaVoiceRoutes(settings, {
    ...memoryDeps(),
    consented: (userId) => Promise.resolve(consented.has(userId)),
  })
    .onError(errorHandler)
    .request('/capabilities', {
      headers: { Authorization: `Bearer ${token}` },
    })

  return {
    status: response.status,
    body: await response.json(),
    cache: response.headers.get('Cache-Control'),
    standard: response.headers.get('x-mexerica-standard-dictation'),
  }
}

test('an area that is off answers like a server without voice', async () => {
  expect(await read(off)).toMatchObject({ status: 200, body: {}, cache: 'no-store' })
})

test('the answer says beside its body whether this server has dictation of its own', async () => {
  const key = config.voice.openaiApiKey

  try {
    delete config.voice.openaiApiKey
    expect((await read(off)).standard).toBe('0')
    config.voice.openaiApiKey = 'fixture'
    expect(await read(off)).toMatchObject({ body: {}, standard: '1' })
  } finally {
    if (key) config.voice.openaiApiKey = key
    else delete config.voice.openaiApiKey
  }
})

test('the version 1 offer carries the limits and only the parts that are on', async () => {
  const { body } = await read(on)

  expect(body).toEqual({
    voice: {
      version: 1,
      call: [],
      keys: ['openai', 'google', 'xai'],
      realtime: [],
      tts: [],
      stt: [],
      speechVoices: [],
      limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
    },
  })
})

test('the screen in blocks is announced only with its switch on, as one more optional field', async () => {
  const before = (await read(on)).body as { voice: Record<string, unknown> }
  const { body } = (await read({ ...on, settingsV2: true })) as {
    body: { voice: Record<string, unknown> }
  }

  expect(body.voice.settingsV2).toBe(true)
  expect((await read({ ...on, settingsV2: false })).body).toEqual(before)
  expect((await read({ ...off, settingsV2: true })).body).toEqual({})
  // An app before it reads version 1 and drops what it does not know: the rest is unchanged.
  const { settingsV2: _, ...rest } = body.voice

  expect(rest).toEqual(before.voice)
  expect(rest.version).toBe(1)
})

test('the voice per Bot is announced only with its switch on, as one more optional field', async () => {
  const before = (await read(on)).body as { voice: Record<string, unknown> }
  const { body } = (await read({ ...on, botVoice: true })) as {
    body: { voice: Record<string, unknown> }
  }

  expect(body.voice.botVoice).toBe(1)
  expect(body.voice.botVoiceAreas).toBeUndefined()
  const modern = await read({ ...on, botVoice: true, settingsV2: true })

  expect(modern.body).toMatchObject({
    voice: { botVoice: 1, botVoiceAreas: { version: 1, maxBots: 50 } },
  })
  expect((await read({ ...on, botVoice: false })).body).toEqual(before)
  expect((await read({ ...off, botVoice: true })).body).toEqual({})
  const { botVoice: _, botVoiceAreas: _areas, ...rest } = body.voice

  expect(rest).toEqual(before.voice)
  expect(rest.version).toBe(1)
})

test('a part switch announces only what this build implements', () => {
  const implemented = {
    call: ['speech', 'realtime'] as const,
    keys: VOICE_PROVIDERS,
    realtime: ['openai'] as const,
    tts: ['openai', 'google'] as const,
    stt: ['xai'] as const,
    speechVoices: VOICE_PROVIDERS,
  }

  expect(voiceCapabilities(on, implemented)).toMatchObject({
    call: ['speech'],
    keys: ['openai', 'google', 'xai'],
    realtime: [],
    tts: [],
    stt: [],
    speechVoices: [],
  })
  expect(
    voiceCapabilities({ ...on, realtime: true, tts: true, stt: true }, implemented),
  ).toMatchObject({
    call: ['speech', 'realtime'],
    realtime: ['openai'],
    tts: ['openai', 'google'],
    speechVoices: ['openai', 'google'],
    stt: ['xai'],
    dictationHints: 1,
  })
})

test('a token without an app sign-in and anyone signed out are refused', async () => {
  for (const token of [
    'fixture-no-session',
    'fixture-cli-personal',
    'fixture-cli-agent',
    'fixture-agent-run',
  ]) {
    const answer = await read(on, token)

    expect(answer.status).toBe(403)
    expect(answer.cache).toBe('no-store')
    expect(answer.body).not.toHaveProperty('voice')
  }
  expect((await read(on, 'nobody')).status).toBe(401)
})

test('voice needs the AI sharing consent, even when the client sends no notice version', async () => {
  const fixture = tokens['fixture-session'] as { user: { id: string } }

  consented.delete(fixture.user.id)
  try {
    const { status, body } = await read(on)

    expect(status).toBe(403)
    expect(body).toMatchObject({ error: { code: 'ai_consent_required' } })
  } finally {
    consented.add(fixture.user.id)
  }
})

test('saved keys are seen and removed by the person or their own CLI token, never by a Bot or a task', async () => {
  const app = createMexericaVoiceRoutes(off, {
    ...memoryDeps(),
    consented: () => Promise.resolve(false),
  }).onError(errorHandler)
  const call = (method: string, path: string, token: string) =>
    app.request(path, { method, headers: { Authorization: `Bearer ${token}` } })

  for (const token of ['fixture-session', 'fixture-cli-personal']) {
    expect(await (await call('GET', '/keys', token)).json()).toEqual({ keys: [] })
    expect((await call('DELETE', '/keys/openai', token)).status).toBe(204)
  }
  for (const token of ['fixture-no-session', 'fixture-cli-agent', 'fixture-agent-run']) {
    expect((await call('GET', '/keys', token)).status).toBe(403)
    expect((await call('DELETE', '/keys/openai', token)).status).toBe(403)
  }
  expect((await call('GET', '/keys', 'nobody')).status).toBe(401)
  expect((await call('PUT', '/keys/openai', 'fixture-cli-personal')).status).toBe(403)
})
