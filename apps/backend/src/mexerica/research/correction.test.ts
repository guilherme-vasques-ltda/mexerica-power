import { describe, expect, test } from 'bun:test'
import { BSON } from 'mongodb'

import { checkCorrection } from './correction'
import { answered, BOT, MAKER, researchDeps } from './test-doubles'

import type { CorrectionAttempt, CorrectionStore } from './correction-store'
import type { ResearchService } from './services'

const SOURCE = 'https://shop.example.com/returns'
const ORIGINAL = 'The deadline for returns is 30 days.'
const CORRECTED = 'The deadline for returns is 15 days.'
const REFERENCE = `${CORRECTED}\nThe quote remains valid for 30 days.`
const page = (text: string, url = SOURCE) => answered({ results: [{ url, text }] })

function inMemory(): CorrectionStore {
  let saved: CorrectionAttempt | undefined

  return {
    get: () => Promise.resolve(saved ? structuredClone(saved) : null),
    create: (row) => {
      if (saved) return Promise.resolve(false)
      saved = {
        ...structuredClone(row),
        pin: BSON.deserialize(BSON.serialize(row.pin)) as CorrectionAttempt['pin'],
      }

      return Promise.resolve(true)
    },
    takeSecond: (_id, claimDigest, startedAt) => {
      if (!saved || saved.second || saved.first.result?.status !== 'contradiction')
        return Promise.resolve(false)
      saved.second = { claimDigest, startedAt }

      return Promise.resolve(true)
    },
    finish: (_id, phase, result) => {
      const reading = saved?.[phase]

      if (reading) reading.result = result

      return Promise.resolve()
    },
  }
}

async function fixture() {
  const base = researchDeps()

  await base.choices.setActive(MAKER, 'exa')
  await base.choices.allowBot(MAKER, 'exa', BOT.sessionId, true)
  const document = { id: 'draft', version: 3, sequence: 4 }
  const live = { sequence: document.sequence }
  const initial = {
    attempt: `${base.state.now.getTime()}-2baeb450-495f-496e-a496-9a18166fe712`,
    document,
    claim: ORIGINAL,
    sourceUrl: SOURCE,
  }
  const deps = {
    research: base.deps,
    store: inMemory(),
    current: (_bot: typeof BOT, selected: typeof document) =>
      Promise.resolve(selected.sequence === live.sequence),
    contains: () => Promise.resolve(true),
  }

  base.state.answer = () => page(REFERENCE)

  return {
    ...base,
    live,
    deps,
    read: (correction?: string, service: ResearchService = 'exa') =>
      checkCorrection(deps, BOT, { ...initial, correction, service }),
  }
}

describe('private draft correction', () => {
  test('records a literal disagreement, rechecks the correction freshly, and dedupes both charges', async () => {
    const { read, state, calls, metered } = await fixture()
    const first = await Promise.all([read(), read()])

    expect(first).toContainEqual(
      expect.objectContaining({
        first: {
          status: 'contradiction',
          excerpt: CORRECTED,
          checkedAt: '2026-12-21T12:00:00.000Z',
          calls: 1,
        },
      }),
    )
    expect(calls).toHaveLength(1)
    expect(await read('  THE deadline for returns is 30 days!')).toMatchObject({
      state: 'unchanged',
    })
    expect(calls).toHaveLength(1)

    state.now = new Date('2026-12-21T12:03:00.000Z')
    await Promise.all([read(CORRECTED), read(CORRECTED)])
    const repeated = await read(CORRECTED)

    expect(repeated).toMatchObject({
      state: 'ready',
      second: {
        status: 'supported',
        excerpt: CORRECTED,
        checkedAt: '2026-12-21T12:03:00.000Z',
        calls: 1,
      },
    })
    expect(calls).toHaveLength(2)
    expect(metered).toHaveLength(2)
    expect(calls.map((call) => JSON.parse(call.body!))).toEqual([
      { urls: [SOURCE], text: { maxCharacters: expect.any(Number) }, maxAgeHours: 0 },
      { urls: [SOURCE], text: { maxCharacters: expect.any(Number) }, maxAgeHours: 0 },
    ])
    await expect(read('The deadline for returns is 12 days.')).rejects.toThrow()
    expect(calls).toHaveLength(2)
  })

  test('a matching number in the wrong context is no evidence', async () => {
    const { read, state } = await fixture()

    await read()
    state.answer = () => page('The quote remains valid for 15 days.')

    expect(await read(CORRECTED)).toMatchObject({ second: { status: 'unproven', calls: 1 } })
  })

  test('a correction can still contradict the fresh source', async () => {
    const { read } = await fixture()

    await read()

    expect(await read('The deadline for returns is 31 days.')).toMatchObject({
      second: { status: 'contradiction', excerpt: CORRECTED },
    })
  })

  test('discard late proof upon a private revision change and keep the usage', async () => {
    const { read, live, state, calls } = await fixture()

    await read()
    state.answer = () => {
      live.sequence += 1

      return page(REFERENCE)
    }

    expect(await read(CORRECTED)).toMatchObject({
      state: 'changed',
      first: { status: 'unproven', calls: 1 },
      second: { status: 'unproven', calls: 1 },
    })
    expect(calls).toHaveLength(2)
  })

  test('a revoked grant restored before the second request still prevents the charge', async () => {
    const { read, calls, choices } = await fixture()

    await read()
    await choices.allowBot(MAKER, 'exa', BOT.sessionId, false)
    await choices.allowBot(MAKER, 'exa', BOT.sessionId, true)

    expect(await read(CORRECTED)).toMatchObject({ state: 'changed', second: undefined })
    expect(calls).toHaveLength(1)
  })

  test('no fallback or proof after a service change and change back', async () => {
    const { read, calls, choices } = await fixture()

    await read()
    await choices.setActive(MAKER, 'firecrawl')
    await choices.setActive(MAKER, 'exa')

    expect(await read(CORRECTED)).toMatchObject({ state: 'changed', second: undefined })
    expect(calls).toHaveLength(1)
  })

  test('snippets, missing pages and unexpected origins cannot yield proof', async () => {
    for (const response of [
      answered({ results: [{ url: SOURCE, highlights: [CORRECTED] }] }),
      answered({}, 403),
      page(REFERENCE, 'https://shop.example.com/terms'),
    ]) {
      const { read, state, calls } = await fixture()

      state.answer = () => response
      expect(await read()).toMatchObject({ first: { status: 'unproven' }, second: undefined })
      expect(await read(CORRECTED)).toMatchObject({ second: undefined })
      expect(calls).toHaveLength(1)
    }
  })
})

test('Firecrawl needs the actual origin and refreshes the same URL', async () => {
  const { read, state, choices, calls, metered } = await fixture()

  await choices.setActive(MAKER, 'firecrawl')
  await choices.allowBot(MAKER, 'firecrawl', BOT.sessionId, true)
  state.answer = () =>
    answered({
      success: true,
      data: { markdown: REFERENCE, metadata: { url: SOURCE, statusCode: 200 } },
    })
  expect(await read()).toMatchObject({ state: 'unavailable' })
  await read(undefined, 'firecrawl')
  state.answer = () =>
    answered({
      success: true,
      data: { markdown: REFERENCE, metadata: { statusCode: 200 } },
    })
  expect(await read(CORRECTED, 'firecrawl')).toMatchObject({
    second: { status: 'unproven', calls: 1 },
  })
  expect(metered.map((item) => item.provider)).toEqual(['firecrawl', 'firecrawl'])
  expect(calls.map((call) => JSON.parse(call.body!))).toEqual([
    expect.objectContaining({ url: SOURCE, maxAge: 0, storeInCache: false }),
    expect.objectContaining({ url: SOURCE, maxAge: 0, storeInCache: false }),
  ])
})
