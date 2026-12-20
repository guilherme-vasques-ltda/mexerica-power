// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { createLiveSessionHandler } from './live-session'
import type { LiveProvider } from '../../../../../packages/skyberga/src/v1.4.ts'

const scope = {
  userId: 'owner',
  deviceId: 'computer',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 3,
  mode: 'show' as const,
}

function request(provider: LiveProvider, credentialSource = 'cloud') {
  return new Request('https://mexerica.test/teams/team/skyberga/live/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      streamId: '1212abcd-1234-4234-8123-a123456789ab',
      grant: scope,
      config: {
        provider,
        credentialSource,
        voiceEnabled: true,
        videoEnabled: true,
        maxFps: 1,
      },
    }),
  })
}

test('disabled Live gateway rejects before authorizing or minting', async () => {
  const unexpected = () => {
    throw new Error('disabled')
  }
  const route = createLiveSessionHandler({
    enabled: () => false,
    key: unexpected,
    authorize: unexpected,
    fetch: unexpected,
  })

  expect((await route(request('openai_realtime'))).status).toBe(404)
})

for (const provider of ['gemini_live', 'openai_realtime'] as const) {
  test('the cloud gateway mints only for the selected provider: ' + provider, async () => {
    const approvals: boolean[] = []
    const calls: string[] = []
    const route = createLiveSessionHandler({
      enabled: () => true,
      key: (selected) => {
        expect(selected).toBe(provider)

        return 'cloud-key'
      },
      authorize: async (grant, config, claim, streamId) => {
        expect(streamId).toBe('1212abcd-1234-4234-8123-a123456789ab')
        expect(grant).toEqual(scope)
        expect(config.provider).toBe(provider)
        approvals.push(claim)

        return true
      },
      fetch: async (url, init) => {
        calls.push(url)
        expect(init?.redirect).toBe('error')

        return Response.json(
          provider === 'gemini_live' ? { name: 'auth_tokens/temp' } : { value: 'ek_temp' },
        )
      },
    })
    const response = await route(request(provider))

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      provider,
      token: provider === 'gemini_live' ? 'auth_tokens/temp' : 'ek_temp',
    })
    expect(approvals).toEqual([true, false])
    expect(calls).toEqual([
      provider === 'gemini_live'
        ? 'https://generativelanguage.googleapis.com/v1beta/auth_tokens'
        : 'https://api.openai.com/v1/realtime/client_secrets',
    ])
    expect((await route(request(provider, 'byok'))).status).toBe(400)
    expect(calls).toHaveLength(1)
  })

  test(
    'the cloud gateway discards a token if consent was revoked while minting: ' + provider,
    async () => {
      let calls = 0
      const route = createLiveSessionHandler({
        enabled: () => true,
        key: () => 'cloud-key',
        authorize: async () => ++calls === 1,
        fetch: async () => Response.json({ name: 'auth_tokens/temp', value: 'ek_temp' }),
      })
      const response = await route(request(provider))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'live_consent_revoked' })
    },
  )
}

test('the Gemini token locks the stable model, compression, resumption and transcription for the whole session', async () => {
  let body: Record<string, unknown> = {}
  const before = Date.now()
  const route = createLiveSessionHandler({
    enabled: () => true,
    key: () => 'cloud-key',
    authorize: async () => true,
    fetch: async (_url, init) => {
      body = JSON.parse(init.body as string) as Record<string, unknown>

      return Response.json({ name: 'auth_tokens/temp' })
    },
  })

  expect((await route(request('gemini_live'))).status).toBe(200)
  expect(body.uses).toBe(1)
  expect(body.bidiGenerateContentSetup).toEqual({
    model: 'models/gemini-live-1',
    generationConfig: { responseModalities: ['AUDIO'] },
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: {},
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  })
  const expires = Date.parse(String(body.expireTime)) - before

  expect(expires).toBeGreaterThanOrEqual(2 * 60 * 60_000 - 1000)
  expect(expires).toBeLessThanOrEqual(2 * 60 * 60_000 + 5000)
  expect(Date.parse(String(body.newSessionExpireTime)) - before).toBeLessThanOrEqual(65_000)
})
