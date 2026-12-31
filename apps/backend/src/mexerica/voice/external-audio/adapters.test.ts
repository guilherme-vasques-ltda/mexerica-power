import { expect, test } from 'bun:test'

import { voiceModelAdapters } from './index'

import type { Upstream } from '../keys'
import type { VoiceModelAdapter } from '../model-adapter-contract'

const KEY = 'fake-fixture-key'
const audio = { bytes: new Uint8Array([1, 2, 3]), type: 'audio/wav', extension: 'wav' }
const context = { key: KEY, signal: new AbortController().signal }

const adapter = (provider: string): VoiceModelAdapter =>
  voiceModelAdapters.find((entry) => entry.provider === provider)!

const mockUpstream = (reply: () => Response) => {
  const requests: { url: string; init: RequestInit }[] = []
  const upstream: Upstream = (url, init) => {
    requests.push({ url, init })

    return Promise.resolve(reply())
  }

  return { requests, upstream }
}

const jsonBody = (body: RequestInit['body']): unknown => {
  if (typeof body !== 'string') throw new Error('Expected a JSON request')

  return JSON.parse(body) as unknown
}

test('OpenRouter sends the documented Qwen model and voice and returns binary MP3', async () => {
  const { requests, upstream } = mockUpstream(
    () => new Response(audio.bytes, { headers: { 'Content-Type': 'audio/mpeg' } }),
  )
  const model = 'qwen/qwen-audio-3.1-tts-plus'
  const voice = 'longanlingxin_v3.1'
  const speech = await adapter('openrouter').tts!.synthesize({
    ...context,
    model,
    voice,
    text: 'Olá!',
    upstream,
  })

  expect(requests[0]?.url).toBe('https://openrouter.ai/api/v1/audio/speech')
  const init = requests[0]!.init

  expect(init.redirect).toBe('error')
  expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${KEY}`)
  expect(jsonBody(init.body)).toEqual({
    model,
    voice,
    input: 'Olá!',
    response_format: 'mp3',
  })
  expect(speech.type).toBe('audio/mpeg')
  expect(await new Response(speech.body).bytes()).toEqual(audio.bytes)
})

test('OpenRouter posts audio bytes in multipart to the dedicated transcription endpoint', async () => {
  const { requests, upstream } = mockUpstream(() =>
    Response.json({ text: '  bom dia ', language: 'pt' }),
  )
  const model = 'qwen/qwen-audio-3.1-asr-flash'

  expect(
    await adapter('openrouter').stt!.transcribe({ ...context, model, audio, upstream }),
  ).toEqual({
    text: 'bom dia',
    language: 'pt',
  })
  expect(requests[0]?.url).toBe('https://openrouter.ai/api/v1/audio/transcriptions')
  const init = requests[0]!.init
  const form = init.body as FormData
  const file = form.get('file') as File

  expect(new Headers(init.headers).has('Content-Type')).toBe(false)
  expect(form.get('model')).toBe(model)
  expect(file.name).toBe('recording.wav')
  expect(await file.bytes()).toEqual(audio.bytes)
})

test('OpenRouter Nova-3 accepts a Portuguese language hint without requesting diarization', async () => {
  const { requests, upstream } = mockUpstream(() => Response.json({ text: ' bom dia ' }))

  expect(
    await adapter('openrouter').stt!.transcribe({
      ...context,
      model: 'deepgram/nova-3',
      audio,
      hints: { language: 'pt-PT', vocabulary: [] },
      upstream,
    }),
  ).toEqual({ text: 'bom dia' })
  const form = requests[0]!.init.body as FormData

  expect(form.get('model')).toBe('deepgram/nova-3')
  expect(form.get('language')).toBe('pt')
  expect(form.has('diarize')).toBe(false)
})

test('sends the documented inline base64 request for OpenRouter Qwen3 ASR 1.7B', async () => {
  const { requests, upstream } = mockUpstream(() => Response.json({ text: ' bom dia ' }))

  expect(
    await adapter('openrouter').stt!.transcribe({
      ...context,
      model: 'qwen/qwen3-asr-1.7b',
      audio,
      upstream,
    }),
  ).toEqual({ text: 'bom dia' })
  expect(new Headers(requests[0]?.init.headers).get('Content-Type')).toBe('application/json')
  expect(jsonBody(requests[0]?.init.body)).toEqual({
    model: 'qwen/qwen3-asr-1.7b',
    input_audio: { data: 'AQID', format: 'wav' },
  })
})

test('Vercel uses dedicated v4 requests and decodes base64 audio', async () => {
  const tts = mockUpstream(() => Response.json({ audio: 'AQID', warnings: [] }))
  const stt = mockUpstream(() => Response.json({ text: 'hello', language: 'en', segments: [] }))
  const vercel = adapter('vercel')
  const speech = await vercel.tts!.synthesize({
    ...context,
    model: 'elevenlabs/eleven-v4',
    voice: 'hpp4J3VqNfWAUOO0d1Us',
    text: 'Hello',
    upstream: tts.upstream,
  })

  expect(speech.type).toBe('audio/mpeg')
  expect(await new Response(speech.body).bytes()).toEqual(audio.bytes)
  expect(
    await vercel.stt!.transcribe({
      ...context,
      model: 'openai/gpt-transcribe',
      audio,
      hints: { language: 'pt-BR', vocabulary: ['Berga'] },
      upstream: stt.upstream,
    }),
  ).toEqual({ text: 'hello', language: 'en' })

  for (const [kind, request, model, body] of [
    [
      'speech',
      tts.requests[0]!,
      'elevenlabs/eleven-v4',
      {
        text: 'Hello',
        voice: 'hpp4J3VqNfWAUOO0d1Us',
        outputFormat: 'mp3',
      },
    ],
    [
      'transcription',
      stt.requests[0]!,
      'openai/gpt-transcribe',
      {
        audio: 'AQID',
        mediaType: 'audio/wav',
        providerOptions: { openai: { languages: ['pt'], keywords: ['Berga'] } },
      },
    ],
  ] as const) {
    const headers = new Headers(request.init.headers)

    expect(request.url).toBe(`https://ai-gateway.vercel.sh/v4/ai/${kind}-model`)
    expect(headers.get('Authorization')).toBe(`Bearer ${KEY}`)
    expect(headers.get('ai-model-id')).toBe(model)
    expect(headers.get('ai-gateway-protocol-version')).toBe('0.0.1')
    expect(headers.get(`ai-${kind}-model-specification-version`)).toBe('4')
    expect(jsonBody(request.init.body)).toEqual(body)
  }
})

test.each([
  ['flux-tts', 'flux-bianca-pt', 'v2'],
  ['aura-2', 'aura-2-thalia-en', 'v1'],
])('Deepgram selects the route using the model family (%s)', async (model, voice, version) => {
  const { requests, upstream } = mockUpstream(
    () => new Response(audio.bytes, { headers: { 'Content-Type': 'audio/mpeg' } }),
  )
  const result = await adapter('deepgram').tts!.synthesize({
    ...context,
    model,
    voice,
    text: 'Olá',
    upstream,
  })
  const request = requests[0]!
  const url = new URL(request.url)

  expect(url.origin + url.pathname).toBe(`https://api.deepgram.com/${version}/speak`)
  expect(url.searchParams.get('model')).toBe(voice)
  expect(url.searchParams.get('encoding')).toBe('mp3')
  expect(url.searchParams.get('mip_opt_out')).toBe('true')
  expect(new Headers(request.init.headers).get('Authorization')).toBe(`Token ${KEY}`)
  expect(jsonBody(request.init.body)).toEqual({ text: 'Olá' })
  expect(result.type).toBe('audio/mpeg')
})

test('rejects incompatible model/voice combinations and excess text before reaching Deepgram', async () => {
  const { requests, upstream } = mockUpstream(() => new Response('unexpected'))
  const tts = adapter('deepgram').tts!
  const input = { ...context, model: 'flux-tts', voice: 'flux-bianca-pt', text: 'Olá', upstream }

  await expect(tts.synthesize({ ...input, voice: 'aura-2-thalia-en' })).rejects.toMatchObject({
    code: 'voice_choice_invalid',
  })
  await expect(tts.synthesize({ ...input, text: 'a'.repeat(2_001) })).rejects.toMatchObject({
    code: 'voice_text_invalid',
  })
  expect(requests).toHaveLength(0)
})

test('HTTP failures are mapped without reading provider secrets in error bodies', async () => {
  let canceled = false
  const { upstream } = mockUpstream(
    () =>
      new Response(
        new ReadableStream({
          cancel() {
            canceled = true
          },
        }),
        { status: 429 },
      ),
  )

  await expect(
    adapter('vercel').stt!.transcribe({
      ...context,
      model: 'openai/gpt-transcribe',
      audio,
      upstream,
    }),
  ).rejects.toMatchObject({ code: 'voice_provider_limited' })
  expect(canceled).toBe(true)
})

test.each([
  [401, 'voice_key_invalid'],
  [403, 'voice_provider_refused'],
  [402, 'voice_provider_no_credit'],
  [502, 'voice_provider_unreachable'],
])('classifies HTTP %s without exposing the provider body', async (status, code) => {
  const { upstream } = mockUpstream(() => new Response(KEY, { status }))

  await expect(
    adapter('openrouter').stt!.transcribe({
      ...context,
      model: 'qwen/qwen-audio-3.1-asr-flash',
      audio,
      upstream,
    }),
  ).rejects.toMatchObject({ code })
})

test.each([
  ['openrouter', 'https://openrouter.ai/api/v1/key', `Bearer ${KEY}`],
  ['vercel', 'https://ai-gateway.vercel.sh/v1/credits', `Bearer ${KEY}`],
  ['deepgram', 'https://api.deepgram.com/v1/projects', `Token ${KEY}`],
])(
  'checks %s credentials without asking to generate audio',
  async (provider, url, authorization) => {
    const { upstream, requests } = mockUpstream(() => new Response(null, { status: 401 }))

    expect(await adapter(provider).checkKey!(KEY, upstream)).toBe('invalid')
    expect(requests[0]?.url).toBe(url)
    expect(requests[0]?.init.method ?? 'GET').toBe('GET')
    expect(new Headers(requests[0]?.init.headers).get('authorization')).toBe(authorization)
    expect(requests[0]?.init.redirect).toBe('error')
  },
)

test('rejects WebM for MAI-Transcribe before forwarding it to the gateway', async () => {
  const { upstream, requests } = mockUpstream(() => new Response('unexpected'))

  await expect(
    adapter('vercel').stt!.transcribe({
      ...context,
      model: 'microsoft/mai-transcribe-2',
      audio: { ...audio, type: 'audio/webm', extension: 'webm' },
      upstream,
    }),
  ).rejects.toMatchObject({ code: 'voice_audio_invalid' })
  expect(requests).toHaveLength(0)
})

test('cancels an over-limit binary stream even when content length is absent', async () => {
  let canceled = false
  const { upstream } = mockUpstream(
    () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(new Uint8Array(16 * 1024 * 1024))
          },
          cancel() {
            canceled = true
          },
        }),
        { headers: { 'Content-Type': 'audio/mpeg' } },
      ),
  )
  const speech = await adapter('deepgram').tts!.synthesize({
    ...context,
    model: 'flux-tts',
    voice: 'flux-bianca-pt',
    text: 'Olá',
    upstream,
  })

  await expect(new Response(speech.body).arrayBuffer()).rejects.toMatchObject({
    code: 'voice_audio_too_large',
  })
  expect(canceled).toBe(true)
})

test('never plays success responses containing malformed base64 instead of audio', async () => {
  const { upstream } = mockUpstream(() => Response.json({ audio: 'AB-_' }))

  await expect(
    adapter('vercel').tts!.synthesize({
      ...context,
      model: 'elevenlabs/eleven-v4',
      voice: 'hpp4J3VqNfWAUOO0d1Us',
      text: 'Hello',
      upstream,
    }),
  ).rejects.toMatchObject({ code: 'voice_provider_unreachable' })
})

test('routes Gemini over Vercel to WAV rather than assuming every speech model returns MP3', async () => {
  const bytes = Buffer.from('RIFF$\u0000\u0000\u0000WAVE')
  const { upstream, requests } = mockUpstream(() =>
    Response.json({ audio: bytes.toString('base64'), warnings: [] }),
  )
  const result = await adapter('vercel').tts!.synthesize({
    ...context,
    model: 'google/gemini-3.8-flash-tts',
    voice: 'Kore',
    text: 'Olá',
    upstream,
  })

  expect(result.type).toBe('audio/wav')
  expect(Buffer.from(await new Response(result.body).arrayBuffer())).toEqual(bytes)
  expect(jsonBody(requests[0]?.init.body)).toMatchObject({ outputFormat: 'wav' })
})

test('no unlisted model can use the connection even if its provider has a wider catalog', async () => {
  const { upstream, requests } = mockUpstream(() => new Response('unexpected'))

  await expect(
    adapter('openrouter').stt!.transcribe({
      ...context,
      model: 'meta/muse-voice-transcribe-1.0',
      audio,
      upstream,
    }),
  ).rejects.toMatchObject({ code: 'voice_choice_invalid' })
  expect(requests).toHaveLength(0)
})

test('distinguishes expired deadlines from provider errors and never starts a timed-out request', async () => {
  const { upstream, requests } = mockUpstream(() => new Response('unexpected'))

  await expect(
    adapter('openrouter').stt!.transcribe({
      ...context,
      signal: AbortSignal.abort(new DOMException('expired fixture', 'TimeoutError')),
      model: 'qwen/qwen-audio-3.1-asr-flash',
      audio,
      upstream,
    }),
  ).rejects.toMatchObject({ code: 'voice_provider_timeout' })
  expect(requests).toHaveLength(0)
})

test('Qwen sends the recording inline to Singapore and reports the seconds it billed', async () => {
  const { requests, upstream } = mockUpstream(() =>
    Response.json({ text: ' Bom dia, Berga. ', usage: { duration: 4 } }),
  )

  expect(
    await adapter('qwen').stt!.transcribe({
      ...context,
      model: 'qwen-audio-4-asr',
      audio,
      hints: { language: 'pt-BR', vocabulary: ['Berga', 'Mexerica'] },
      upstream,
    }),
  ).toEqual({ text: 'Bom dia, Berga.', seconds: 4 })
  expect(requests).toHaveLength(1)
  expect(requests[0]?.url).toBe(
    'https://ap-southeast-1.maas.qwencloudapi.com/api/v1/services/aigc/multimodal-generation/generation',
  )
  const init = requests[0]!.init

  expect(init.redirect).toBe('error')
  expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${KEY}`)
  expect(jsonBody(init.body)).toEqual({
    model: 'qwen-audio-4-asr',
    input: {
      messages: [
        {
          role: 'user',
          content: [{ type: 'input_audio', input_audio: { data: 'data:audio/wav;base64,AQID' } }],
        },
      ],
    },
    parameters: {
      format: 'wav',
      acoustic_scene: 'near_field',
      language_hints: ['pt'],
      vocabulary: { Berga: 4, Mexerica: 4 },
    },
  })
})

test('Qwen refuses a recording its JSON body cannot carry before calling the provider', async () => {
  const { requests, upstream } = mockUpstream(() => Response.json({ text: 'x' }))
  const large = { ...audio, bytes: new Uint8Array(7_000_001) }

  await expect(
    adapter('qwen').stt!.transcribe({
      ...context,
      model: 'qwen-audio-4-asr',
      audio: large,
      upstream,
    }),
  ).rejects.toMatchObject({ code: 'recording_too_large' })
  expect(requests).toHaveLength(0)
})

const events = (...parts: unknown[]) =>
  parts.map((part) => `event:result\ndata:${JSON.stringify(part)}\n\n`).join('')
const eventStream = (text: string) => {
  const bytes = new TextEncoder().encode(text)
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 11) controller.enqueue(bytes.slice(at, at + 11))
      controller.close()
    },
  })

  return new Response(body, { headers: { 'Content-Type': 'text/event-stream;charset=UTF-8' } })
}
const read = (upstream: Upstream) =>
  adapter('qwen').tts!.synthesize({
    ...context,
    model: 'qwen-audio-4-tts',
    voice: 'longanlingxin_v4',
    text: 'Olá!',
    upstream,
  })

test('Qwen joins the audio pieces of its events and never follows the link to the file', async () => {
  const { requests, upstream } = mockUpstream(() =>
    eventStream(
      events(
        { output: { type: 'sentence-begin', audio: { data: '' } } },
        { output: { type: 'sentence-synthesis', audio: { data: 'AQ==' } } },
        { output: { type: 'sentence-synthesis', audio: { data: 'AgM=' } } },
        { output: { finish_reason: 'stop', audio: { data: '', url: 'https://example.com/a' } } },
      ),
    ),
  )
  const speech = await read(upstream)

  expect(speech.type).toBe('audio/mpeg')
  expect(await new Response(speech.body).bytes()).toEqual(audio.bytes)
  expect(requests).toHaveLength(1)
  expect(new Headers(requests[0]!.init.headers).get('X-DashScope-SSE')).toBe('enable')
  expect(jsonBody(requests[0]!.init.body)).toEqual({
    model: 'qwen-audio-4-tts',
    input: { text: 'Olá!', voice: 'longanlingxin_v4', format: 'mp3', sample_rate: 24_000 },
  })
})

test('Qwen speech that fails midway or brings no audio is an error, without the provider text', async () => {
  for (const reply of [
    events({ output: { audio: { data: 'AQ==' } } }, { code: 'InternalError', message: KEY }),
    events({ output: { audio: { data: '' } } }),
    'data:{broken\n\n',
  ]) {
    const speech = await read(mockUpstream(() => eventStream(reply)).upstream)
    const failure: unknown = await new Response(speech.body).bytes().catch((error) => error)

    expect(failure).toMatchObject({ code: 'voice_provider_unreachable' })
    expect(String(failure)).not.toContain(KEY)
  }
  await expect(read(mockUpstream(() => Response.json({})).upstream)).rejects.toMatchObject({
    code: 'voice_provider_unreachable',
  })
})

test('Qwen speech stops at an event line that never ends', async () => {
  let sent = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      sent += 1
      controller.enqueue(new Uint8Array(64 * 1024).fill(65))
      if (sent === 200) controller.close()
    },
  })
  const { upstream } = mockUpstream(
    () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
  )
  const speech = await read(upstream)

  await expect(new Response(speech.body).bytes()).rejects.toMatchObject({
    code: 'voice_audio_too_large',
  })
  expect(sent).toBeLessThan(40)
})

test('Qwen checks a key by listing models and never repeats what the provider answered', async () => {
  for (const [status, outcome] of [
    [200, 'ok'],
    [401, 'invalid'],
  ] as const) {
    const { requests, upstream } = mockUpstream(() => new Response(KEY, { status }))

    expect(await adapter('qwen').checkKey!(KEY, upstream)).toBe(outcome)
    expect(requests[0]?.url).toBe(
      'https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1/models',
    )
  }
  const { upstream } = mockUpstream(() => new Response(KEY, { status: 500 }))
  const failure: unknown = await adapter('qwen').checkKey!(KEY, upstream).catch((error) => error)

  expect(failure).toMatchObject({ code: 'voice_provider_unreachable' })
  expect(String(failure)).not.toContain(KEY)
})
