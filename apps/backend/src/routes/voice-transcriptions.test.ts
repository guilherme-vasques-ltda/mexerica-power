import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import type { TeamAuthVariables } from '@/middleware/auth'

const teamId = '64b5f1c2e4b0a1d2c3e4f501'
const otherTeamId = '64b5f1c2e4b0a1d2c3e4f502'
const userId = '64b5f1c2e4b0a1d2c3e4f503'
let subscribed = true

useIdentity({
  authenticateToken: (token: string) =>
    token === 'fixture-session' ? { user: { id: userId, language: 'en' } } : null,
  getTeamMembership: (person: string, team: string) =>
    person === userId && team === teamId ? { role: 'MEMBER', team: {} } : null,
})

useBoxInstaboxLimit({
  teamVcpuLimit: async () => ({ limit: subscribed ? 4 : 0, own: subscribed }),
})

const { voiceTranscriptionsRoutes } = await import('@/routes/voice-transcriptions')

const app = new Hono<{ Variables: TeamAuthVariables }>().onError(errorHandler)

app.use('*', requireAuth)
app.use('/teams/:teamId/*', requireTeamMember())
app.route('/teams/:teamId/voice-transcriptions', voiceTranscriptionsRoutes)

const realFetch = globalThis.fetch
const realVoice = config.voice
const realBillingUrl = config.box.billingUrl
const serverKey = 'fixture-server-credential'
let sent: FormData | null = null
let sentTo = ''
let sentWith: RequestInit | undefined
let calls = 0
let answer: () => Response | Promise<Response>

beforeEach(() => {
  subscribed = true
  sent = null
  sentTo = ''
  sentWith = undefined
  calls = 0
  answer = () => Response.json({ text: '你好', languages: [{ code: 'zh-Hans' }] })
  config.voice = { openaiApiKey: serverKey, openaiBaseUrl: 'https://api.openai.com/v1' }
  config.box.billingUrl = 'https://billing.example.test'
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls += 1
    sentTo = url
    sent = init.body as FormData
    sentWith = init

    return answer()
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
  config.voice = realVoice
  config.box.billingUrl = realBillingUrl
})

function transcribe(
  fields: Record<string, string | Blob> = {},
  {
    team = teamId,
    authenticated = true,
    signal,
  }: { team?: string; authenticated?: boolean; signal?: AbortSignal } = {},
) {
  const form = new FormData()

  for (const [name, value] of Object.entries(fields)) form.append(name, value)

  return app.request(`/teams/${team}/voice-transcriptions`, {
    method: 'POST',
    headers: authenticated ? { Authorization: 'Bearer fixture-session' } : {},
    body: form,
    signal,
  })
}

const audio = new File([new Uint8Array([1, 2, 3])], 'dictation.m4a', { type: 'audio/x-m4a' })

describe('POST /teams/:teamId/voice-transcriptions', () => {
  test('transcribes a subscribed team’s recording with the server key', async () => {
    const res = await transcribe({ file: audio, prompt: 'Termo de exemplo' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: '你好', language: 'chinese' })
    expect(sent?.get('model')).toBe('gpt-transcribe')
    expect(sent?.get('response_format')).toBe('json')
    expect(sent?.get('prompt')).toBe('Termo de exemplo')
    const file = sent?.get('file') as File

    expect(file.name).toBe(audio.name)
    expect(file.type).toBe(audio.type)
    expect(await file.arrayBuffer()).toEqual(await audio.arrayBuffer())
    expect(sentTo).toBe('https://api.openai.com/v1/audio/transcriptions')
    expect(new Headers(sentWith?.headers).get('authorization')).toBe(`Bearer ${serverKey}`)
    expect(sentWith?.redirect).toBe('error')
  })

  test('sends the recording to OPENAI_BASE_URL when it is set', async () => {
    config.voice = {
      openaiApiKey: serverKey,
      openaiBaseUrl: 'https://transcription.example.test/v1',
    }

    expect((await transcribe({ file: audio })).status).toBe(200)
    expect(sentTo).toBe('https://transcription.example.test/v1/audio/transcriptions')
  })

  test.each([
    ['en', 'english'],
    ['pt', 'portuguese'],
    ['zh-Hant', 'chinese'],
    ['yue', 'chinese'],
    ['ja', 'japanese'],
  ])('returns the existing language name for %s without rewriting text', async (code, language) => {
    const text = '  你好 / sample.\n'

    answer = () => Response.json({ text, languages: [{ code }] })

    const res = await transcribe({ file: audio, prompt: '   ' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text, language })
    expect(sent?.get('prompt')).toBeNull()
  })

  test.each([
    [{ text: 'Oi.' }, { text: 'Oi.', language: null }],
    [
      { text: 'Oi.', languages: [] },
      { text: 'Oi.', language: null },
    ],
    [
      { text: '', languages: [] },
      { text: '', language: null },
    ],
    [
      { text: 'Oi.', languages: [null] },
      { text: 'Oi.', language: null },
    ],
    [
      { text: 'Hi.', language: 'english' },
      { text: 'Hi.', language: 'english' },
    ],
  ])('keeps the text/language contract for %j', async (reply, transcript) => {
    answer = () => Response.json(reply)

    const res = await transcribe({ file: audio })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(transcript)
  })

  test('forwards audio at the existing 25 MiB limit in one request with automatic chunking', async () => {
    const largeAudio = new File([new Uint8Array(25 * 1024 * 1024)], 'dictation.webm', {
      type: 'audio/webm',
    })

    expect((await transcribe({ file: largeAudio })).status).toBe(200)
    expect((sent?.get('file') as File).size).toBe(largeAudio.size)
    expect(sent?.get('chunking_strategy')).toBe('auto')
    expect(calls).toBe(1)
  })

  test('rejects audio just above the file limit before sending it', async () => {
    const largeAudio = new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'dictation.webm', {
      type: 'audio/webm',
    })

    const res = await transcribe({ file: largeAudio })

    expect(res.status).toBe(413)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'recording_too_large',
    )
    expect(calls).toBe(0)
  })

  test('refuses requests without a signed-in person or to another team', async () => {
    expect((await transcribe({ file: audio }, { authenticated: false })).status).toBe(401)
    expect((await transcribe({ file: audio }, { team: otherTeamId })).status).toBe(403)
    expect(calls).toBe(0)
  })

  test('refuses a team without a subscription', async () => {
    subscribed = false
    const res = await transcribe({ file: audio })

    expect(res.status).toBe(402)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'subscription_required',
    )
    expect(sent).toBeNull()
  })

  test('lets every team in when the deployment has no billing service', async () => {
    subscribed = false
    config.box.billingUrl = undefined

    expect((await transcribe({ file: audio })).status).toBe(200)
  })

  test('is unavailable without a server key', async () => {
    config.voice = { openaiBaseUrl: 'https://api.openai.com/v1' }

    expect((await transcribe({ file: audio })).status).toBe(503)
    expect(calls).toBe(0)
  })

  test('needs a file', async () => {
    expect((await transcribe({ prompt: 'x' })).status).toBe(400)
    expect(calls).toBe(0)
  })

  test.each([
    ['upstream failure', () => new Response('private provider detail', { status: 500 })],
    ['credential refused', () => new Response('private provider detail', { status: 403 })],
    ['redirect', () => Response.redirect('https://redirect.example.test')],
    ['invalid JSON', () => new Response('private provider detail')],
    ['missing text', () => Response.json({ languages: [{ code: 'en' }] })],
    ['oversized reply', () => Response.json({ text: 'x'.repeat(1024 * 1024) })],
    ['network failure', () => Promise.reject(new Error('private provider detail'))],
  ])('reports %s without exposing upstream details or retrying', async (_reason, reply) => {
    answer = reply

    const res = await transcribe({ file: audio })

    expect(res.status).toBe(503)
    const body = (await res.json()) as { error: { code: string } }

    expect(body.error.code).toBe('transcription_failed')
    expect(JSON.stringify(body)).not.toContain('private provider detail')
    expect(calls).toBe(1)
  })

  const failureLines = async (reply: typeof answer, signal?: AbortSignal) => {
    answer = reply
    const logged = spyOn(console, 'error').mockImplementation(() => {})

    try {
      const res = await transcribe({ file: audio, prompt: 'private prompt' }, { signal })

      expect(res.status).toBe(503)

      return logged.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes('voice.transcription.upstream_failed'))
    } finally {
      logged.mockRestore()
    }
  }

  test('logs the status, type and code of a refusal, never the message', async () => {
    const error = { message: 'bad key sk-abc', type: 'requests', code: 'insufficient_quota' }
    const lines = await failureLines(() => Response.json({ error }, { status: 429 }))

    expect(lines).toHaveLength(1)
    const { ts: _ts, ...logged } = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>

    expect(logged).toEqual({
      level: 'error',
      event: 'voice.transcription.upstream_failed',
      upstreamStatus: 429,
      upstreamErrorType: 'requests',
      upstreamErrorCode: 'insufficient_quota',
    })
  })

  test('text a provider puts in the type or code is not logged', async () => {
    const error = { type: 'words the person said', code: serverKey }
    const [line] = await failureLines(() => Response.json({ error }, { status: 400 }))

    expect(JSON.parse(line ?? '{}')).toMatchObject({
      upstreamStatus: 400,
      upstreamErrorType: 'other',
      upstreamErrorCode: 'other',
    })
    expect(line).not.toContain('words the person said')
    expect(line).not.toContain(serverKey)
    expect(line).not.toContain('private prompt')
  })

  test('a failure with no answer is logged, a dictation the person cancelled is not', async () => {
    const offline = () => Promise.reject(new Error('offline'))

    expect(await failureLines(offline)).toHaveLength(1)
    const cancelled = new AbortController()

    expect(
      await failureLines(() => {
        cancelled.abort()

        return offline()
      }, cancelled.signal),
    ).toHaveLength(0)
  })
})
