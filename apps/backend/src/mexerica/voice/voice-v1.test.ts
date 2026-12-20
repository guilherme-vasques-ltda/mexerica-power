import { expect, test } from 'bun:test'

import { DICTATION, dictationTranscriptOf } from './dictation'
import { dictationHints } from './dictation-hints'
import { googleTranscriptionRequest } from './google-transcription'
import { pcmToWav, providerRefusal, SPEECH, synthesize } from './speech'
import { TRANSCRIPTION, transcribe, transcriptOf } from './transcription'

function jsonBody(body: RequestInit['body']) {
  if (typeof body !== 'string') throw new Error('Expected a JSON request body')

  return JSON.parse(body) as Record<string, unknown>
}

const audio = { bytes: pcmToWav(Uint8Array.of(0, 0), 16_000), type: 'audio/wav', extension: 'wav' }
const secret = 'fixture-voice-key'
const terms = 'Mexerica, Ágata, Código, Mexerica.'
const hints = dictationHints('1', 'pt-BR', terms)

test('only the versioned hint shape supplies Portuguese and bounded vocabulary', async () => {
  expect(dictationHints(undefined, 'pt-BR', terms)).toBeUndefined()
  expect(dictationHints('1', 'pt-BR', terms)).toEqual({
    language: 'pt-BR',
    vocabulary: ['Mexerica', 'Ágata', 'Código'],
  })
  expect(dictationHints('1', 'pt-BR\n', 'Ágata, <script>, \n, ' + 'x'.repeat(51))).toEqual({
    language: undefined,
    vocabulary: ['Ágata'],
  })

  const muse = DICTATION.meta(secret, audio, hints).init.body as FormData
  const request = await (muse.get('request') as Blob).text()

  expect(JSON.parse(request)).toMatchObject({
    mode: 'PUSH_TO_TALK',
    audioEncoding: 'WAV',
    languageBias: ['Portuguese'],
    keywords: hints?.vocabulary,
  })

  const grok = TRANSCRIPTION.xai.request(secret, audio, terms, hints).init.body as FormData

  expect(grok.get('language')).toBe('pt-BR')
  expect(grok.getAll('keyterm')).toEqual(hints?.vocabulary ?? [])
  expect([...grok.keys()].at(-1)).toBe('file')
})

test('compare Google dictation contracts without exposing another production model or a smart mode', async () => {
  for (const model of ['gemini-3.5-transcribe', 'gemini-transcribe-1'] as const) {
    const request = googleTranscriptionRequest(secret, audio, hints, model)

    expect(JSON.parse(request.init.body)).toEqual({
      model,
      store: false,
      input: [
        {
          type: 'audio',
          data: Buffer.from(audio.bytes).toString('base64'),
          mime_type: 'audio/wav',
        },
      ],
      generation_config: {
        transcription_config: {
          mode: { type: 'verbatim' },
          language_codes: ['pt-BR'],
          custom_vocabulary: ['Mexerica', 'Ágata', 'Código'],
        },
      },
    })
  }
  expect(TRANSCRIPTION.google.model).toBe('gemini-3.5-transcribe')
  const legacy = TRANSCRIPTION.google.request(secret, audio, terms)

  expect(jsonBody(legacy.init.body)).not.toHaveProperty('generation_config')
  expect(dictationTranscriptOf('meta', { transcript: '  ' })).toEqual({ text: '', language: null })
  expect(transcriptOf('xai', { text: 'Olá, Ágata.', language: 'pt-BR' })).toEqual({
    text: 'Olá, Ágata.',
    language: 'pt-BR',
  })
  expect(
    transcriptOf('google', {
      steps: [{ type: 'thought', content: [{ type: 'text', text: 'No speech was heard' }] }],
    }),
  ).toEqual({ text: '', language: null })
})

test('a cancelled Grok call cannot deliver a late transcript', async () => {
  const stop = new AbortController()
  const transcript = transcribe(
    'xai',
    secret,
    audio,
    async (_url, init) => {
      expect(init?.signal?.aborted).toBe(false)
      stop.abort()

      return Response.json({ text: 'Olá, Ágata.', language: 'pt-BR' })
    },
    undefined,
    stop.signal,
  )

  await expect(transcript).rejects.toMatchObject({ name: 'AbortError' })
})

test('Google reading keeps Flash and Lite explicit, returns measured units, and never retries', async () => {
  const text = 'Olá, Ágata. A reunião começa às 14h.'
  const requests: Record<string, unknown>[] = []
  const input = [{ type: 'user_input', content: [{ type: 'text', text }] }]

  for (const [model, outputTokens] of [
    ['gemini-3.8-flash-tts', 7],
    ['gemini-3.8-flash-lite-tts', 5],
  ] as const) {
    const response = await synthesize(
      'google',
      secret,
      text,
      async (_url, init) => {
        expect(init?.redirect).toBe('error')
        requests.push(jsonBody(init?.body))

        return Response.json({
          steps: [{ content: [{ type: 'audio', data: 'AAA=' }] }],
          usage: { total_input_tokens: 4, total_output_tokens: outputTokens },
        })
      },
      undefined,
      undefined,
      { model, voice: 'Puck' },
    )

    expect(response.usage).toEqual({ inputTokens: 4, outputTokens })

    const stop = new AbortController()
    const blocked = synthesize(
      'google',
      secret,
      text,
      async (_url, init) => {
        expect(init?.signal?.aborted).toBe(false)
        stop.abort()

        return Response.json({
          steps: [{ content: [{ type: 'audio', data: 'AAA=' }] }],
        })
      },
      stop.signal,
      undefined,
      { model, voice: 'Puck' },
    )

    await expect(blocked).rejects.toMatchObject({ name: 'AbortError' })
  }
  expect(requests.map(({ model, input, store }) => ({ model, input, store }))).toEqual([
    { model: 'gemini-3.8-flash-tts', input, store: false },
    { model: 'gemini-3.8-flash-lite-tts', input, store: false },
  ])
})

test('Grok reading requests automatic language and spoken normalization without invalidating denied keys', () => {
  const body = SPEECH.xai.request(secret, 'Olá, Ágata. A reunião começa às 14h.', {
    model: 'grok-voice-tts',
    voice: 'eve',
  }).init.body

  expect(jsonBody(body)).toMatchObject({ language: 'auto', text_normalization: true })
  expect(providerRefusal(403, 'xai').code).toBe('voice_voice_unavailable')
  expect(providerRefusal(401, 'xai').code).toBe('voice_key_invalid')
})
