import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { createMexericaVoiceRoutes } from './routes'
import { SPEECH_VOICES, sentSpeechChoice, speechChoiceOf } from './speech-voices'
import { memoryDeps } from './test-doubles'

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
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
}

function harness(settings = on) {
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const deps = memoryDeps({
    upstream: (input, init) => {
      calls.push({ url: input, body: JSON.parse((init?.body as string | undefined) ?? '{}') })

      return Promise.resolve(
        input.includes('googleapis')
          ? Response.json({ steps: [{ content: [{ data: 'AAAA', mime_type: 'audio/pcm' }] }] })
          : new Response(new Uint8Array([0xff, 0xfb, 1]), {
              headers: { 'Content-Type': 'audio/mpeg' },
            }),
      )
    },
  })
  const app = createMexericaVoiceRoutes(settings, deps).onError(errorHandler)
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: 'Bearer fixture-person', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const withKey = (provider: 'openai' | 'google' | 'xai') =>
    deps.store.put({
      userId: person,
      provider,
      secret: deps.sealer.seal('fixture-key'),
      revision: 'r1',
      last4: '-key',
      status: 'ok',
      checkedAt: new Date(),
      updatedAt: new Date(),
    })

  return { calls, deps, send, withKey }
}

test('the offer lists each read-aloud provider with its models, voices and the default choice', async () => {
  const { send } = harness()
  const res = await send('GET', '/speech/voices')
  const body = (await res.json()) as { voices: Record<string, unknown> }

  expect(res.status).toBe(200)
  expect(Object.keys(body.voices)).toEqual(['openai', 'google', 'xai'])
  expect(body.voices.xai).toEqual({
    models: [],
    voices: SPEECH_VOICES.xai.voices,
    chosen: { model: null, voice: 'eve' },
  })
  expect(body.voices.openai).toMatchObject({ chosen: { model: 'gpt-4o-mini-tts', voice: 'marin' } })
})

test('a choice is hidden while read aloud is off, as on a server without it', async () => {
  for (const settings of [
    { ...on, tts: false },
    { ...on, enabled: false },
  ]) {
    const { send } = harness(settings)

    expect((await send('GET', '/speech/voices')).status).toBe(404)
    expect((await send('PUT', '/speech/voices/openai', { voice: 'cedar' })).status).toBe(404)
  }
})

test('a saved choice reads every reply, and only listed models and voices are kept', async () => {
  const { calls, send, withKey } = harness()

  await withKey('google')
  const saved = await send('PUT', '/speech/voices/google', {
    model: 'gemini-3.8-flash-lite-tts',
    voice: 'Puck',
  })

  expect(await saved.json()).toEqual({
    chosen: { model: 'gemini-3.8-flash-lite-tts', voice: 'Puck' },
  })
  for (const wrong of [
    { voice: 'nobody' },
    { model: 'gpt-4o-mini-tts', voice: 'Puck' },
    { model: 'gemini-3.8-flash-tts' },
    null,
  ]) {
    const res = await send('PUT', '/speech/voices/google', wrong)

    expect(res.status).toBe(422)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'voice_choice_invalid',
    )
  }
  expect((await send('PUT', '/speech/voices/xai', { model: 'grok', voice: 'eve' })).status).toBe(
    422,
  )
  expect((await send('PUT', '/speech/voices/elevenlabs', { voice: 'eve' })).status).toBe(404)

  expect((await send('POST', '/speech', { provider: 'google', text: 'Oi' })).status).toBe(200)
  expect(calls.at(-1)?.body).toMatchObject({
    model: 'gemini-3.8-flash-lite-tts',
    generation_config: { speech_config: [{ voice: 'Puck' }] },
  })
  const listed = (await (await send('GET', '/speech/voices')).json()) as {
    voices: { google: { chosen: unknown } }
  }

  expect(listed.voices.google.chosen).toEqual({ model: 'gemini-3.8-flash-lite-tts', voice: 'Puck' })
})

test('a preview reads with the voice it sends and leaves the saved choice alone', async () => {
  const { calls, deps, send, withKey } = harness()

  await withKey('xai')
  await send('PUT', '/speech/voices/xai', { voice: 'ara' })
  const preview = await send('POST', '/speech', { provider: 'xai', text: 'Oi', voice: 'leo' })

  expect(preview.status).toBe(200)
  expect(calls.at(-1)?.body).toMatchObject({ voice_id: 'leo' })
  expect(deps.chosen.get(person)?.xai).toEqual({ model: null, voice: 'ara' })
  const wrong = await send('POST', '/speech', { provider: 'xai', text: 'Oi', voice: 'nobody' })

  expect(wrong.status).toBe(422)
  expect(calls).toHaveLength(1)
})

test('an app that predates the choice reads with the saved one, or the default', async () => {
  const { calls, send, withKey } = harness()

  await withKey('openai')
  await send('POST', '/speech', { provider: 'openai', text: 'Oi' })
  expect(calls.at(-1)?.body).toMatchObject({ model: 'gpt-4o-mini-tts', voice: 'marin' })
  await send('PUT', '/speech/voices/openai', { voice: 'cedar' })
  await send('POST', '/speech', { provider: 'openai', text: 'Oi' })
  expect(calls.at(-1)?.body).toMatchObject({ model: 'gpt-4o-mini-tts', voice: 'cedar' })
})

test('a saved choice no longer offered falls back to the default part by part', () => {
  expect(speechChoiceOf('google', { model: 'gone', voice: 'Puck' })).toEqual({
    model: 'gemini-3.8-flash-tts',
    voice: 'Puck',
  })
  expect(speechChoiceOf('openai', { model: 'gpt-4o-mini-tts', voice: 'gone' })).toEqual({
    model: 'gpt-4o-mini-tts',
    voice: 'marin',
  })
  expect(speechChoiceOf('xai', 'broken')).toEqual({ model: null, voice: 'eve' })
  expect(sentSpeechChoice('openai', { voice: 'nova' })).toEqual({
    model: 'gpt-4o-mini-tts',
    voice: 'nova',
  })
})
