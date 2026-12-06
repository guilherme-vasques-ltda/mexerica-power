import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import {
  checkTranslationKey,
  createTranslation,
  readTranslation,
  translationLanguage,
  translationRequest,
} from './mamute-translations'

const API = 'https://api.example.test'
const ID = 'b1a50bd9-e409-4874-8882-f26f57a51fb7'

function provider(answers: [number, unknown][]) {
  const seen: { url: string; init: RequestInit }[] = []
  const upstream = (url: string, init: RequestInit) => {
    seen.push({ url, init })
    const [status, body] = answers.shift() ?? [500, null]

    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  }

  return { seen, upstream }
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return error instanceof AppError ? error.code : String(error)
  }

  return null
}
const syncCode = (run: () => unknown) => codeOf(Promise.resolve().then(run))

describe('translation languages', () => {
  test('ISO 639-1 and FLORES-200 codes, with pt-BR read as pt', () => {
    expect(translationLanguage('pt-BR')).toBe('pt')
    expect(translationLanguage('pt_br')).toBe('pt')
    expect(translationLanguage(' EN ')).toBe('en')
    expect(translationLanguage('por_Latn')).toBe('por_Latn')
    for (const bad of ['', 'english', 'e', 'en-US', 'por_latn', 'pt;rm', 42, null]) {
      expect(translationLanguage(bad)).toBeNull()
    }
  })
})

describe('translation requests', () => {
  test('text and WebVTT need a source and hold their length once per target', () => {
    expect(
      translationRequest({ text: 'Olá', source: 'pt-BR', targets: ['en', 'es'] }, 100),
    ).toEqual({
      body: { text: 'Olá', source: 'pt', targets: ['en', 'es'] },
      maxBilled: 6,
    })
    expect(translationRequest({ vtt: 'WEBVTT', source: 'pt', targets: ['en', 'EN'] }, 100)).toEqual(
      { body: { vtt: 'WEBVTT', source: 'pt', targets: ['en'] }, maxBilled: 6 },
    )
  })

  test('a transcript has no source and may bill up to the limit per target', () => {
    expect(translationRequest({ transcriptId: ID, targets: ['en'] }, 1000)).toEqual({
      body: { transcriptId: ID, targets: ['en'] },
      maxBilled: 1000,
    })
  })

  test('refuses what the provider would refuse, before anything is sent', async () => {
    const eleven = ['en', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh', 'ru', 'ar', 'hi']

    for (const bad of [
      { targets: ['en'] },
      { text: 'a', vtt: 'b', source: 'pt', targets: ['en'] },
      { text: ' ', source: 'pt', targets: ['en'] },
      { text: 'a', targets: ['en'] },
      { text: 'a', source: 'pt', targets: [] },
      { text: 'a', source: 'pt', targets: eleven },
      { text: 'a', source: 'pt', targets: ['pt-BR'] },
      { text: 'a', source: 'pt', targets: ['klingon'] },
      { transcriptId: '../x', targets: ['en'] },
    ]) {
      expect(await syncCode(() => translationRequest(bad, 100))).toBe('translation_request_invalid')
    }
    expect(
      await syncCode(() => translationRequest({ text: 'abc', source: 'pt', targets: ['en'] }, 2)),
    ).toBe('translation_too_long')
  })
})

describe('the translation client', () => {
  const request = translationRequest({ text: 'Olá', source: 'pt', targets: ['en'] }, 100)

  test('creates without waiting, with the key as is, and reads the inline text only', async () => {
    const { seen, upstream } = provider([
      [202, { data: { id: ID, status: 'queued' } }],
      [
        200,
        {
          data: {
            id: ID,
            status: 'done',
            characters: 3,
            billedCharacters: 3,
            translations: [{ language: 'en', content: 'Hi', url: 'https://files.example.test/x' }],
            expiresAt: '2026-12-13T00:00:00Z',
          },
        },
      ],
    ])

    expect(await createTranslation(API, 'key-1', request, upstream)).toEqual({
      status: 'pending',
      id: ID,
    })
    expect(await readTranslation(API, 'key-1', ID, upstream)).toEqual({
      status: 'done',
      id: ID,
      translations: [{ language: 'en', content: 'Hi' }],
      characters: 3,
      billedCharacters: 3,
      expiresAt: '2026-12-13T00:00:00Z',
    })
    expect(seen.map(({ url }) => url)).toEqual([
      `${API}/v1/translations?wait=false`,
      `${API}/v1/translations/${ID}`,
    ])
    expect(seen[0]!.init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(JSON.parse(seen[0]!.init.body as string)).toEqual(request.body)
    expect((seen[0]!.init.headers as Record<string, string>).Authorization).toBe('key-1')
  })

  test('a result too large to inline comes back without content, never fetched', async () => {
    const { seen, upstream } = provider([
      [200, { data: { id: ID, status: 'done', translations: [{ language: 'en', url: 'x' }] } }],
    ])
    const state = await readTranslation(API, 'k', ID, upstream)

    expect(state).toMatchObject({ translations: [{ language: 'en', content: null }] })
    expect(seen).toHaveLength(1)
  })

  test('a failure tells an empty balance apart from anything else', async () => {
    const { upstream } = provider([
      [200, { data: { id: ID, status: 'error', error: 'insufficient_balance: hold' } }],
      [200, { data: { id: ID, status: 'failed', error: 'gpu' } }],
    ])

    expect(await readTranslation(API, 'k', ID, upstream)).toMatchObject({
      reason: 'insufficient_balance',
    })
    expect(await readTranslation(API, 'k', ID, upstream)).toMatchObject({ reason: 'provider' })
  })

  test('errors carry translation codes; another id or state is never trusted', async () => {
    const answers: [number, unknown][] = [
      [401, null],
      [402, null],
      [500, null],
      [200, { data: { id: 'other', status: 'done', translations: [] } }],
      [200, { data: { id: ID, status: 'mystery' } }],
      [200, { data: { id: ID, status: 'done', translations: [{ language: 'xx-YY' }] } }],
    ]
    const { upstream } = provider(answers)
    const codes = []

    for (let i = 0; i < 6; i++) codes.push(await codeOf(readTranslation(API, 'k', ID, upstream)))
    expect(codes).toEqual([
      'translation_key_invalid',
      'translation_no_balance',
      'translation_provider_unreachable',
      'translation_provider_unreachable',
      'translation_provider_unreachable',
      'translation_provider_unreachable',
    ])
    expect(await codeOf(readTranslation(API, 'k', '../balance', upstream))).toBe(
      'translation_provider_unreachable',
    )
  })

  test('an unreachable provider is a translation error', async () => {
    const upstream = () => Promise.reject(new Error('down'))

    expect(await codeOf(createTranslation(API, 'k', request, upstream))).toBe(
      'translation_provider_unreachable',
    )
  })
})

describe('the translation balance of a key', () => {
  test('ok with balance or recharge, apart from a key that is invalid or has no balance', async () => {
    const { seen, upstream } = provider([
      [200, { data: { availableUsd: 2, autoRecharge: false } }],
      [200, { data: { availableUsd: 0, autoRecharge: true } }],
      [200, { data: { availableUsd: 0, autoRecharge: false } }],
      [402, null],
      [401, null],
      [503, null],
    ])
    const statuses = []

    for (let i = 0; i < 6; i++) statuses.push(await checkTranslationKey(API, 'k', upstream))
    expect(statuses).toEqual(['ok', 'ok', 'no_balance', 'no_balance', 'invalid', 'unreachable'])
    expect(seen[0]!.url).toBe(`${API}/v1/translations/balance`)
    expect(await checkTranslationKey(API, 'k', () => Promise.reject(new Error('x')))).toBe(
      'unreachable',
    )
  })
})
