// Reading the rest of a page: from what the question already fetched, never from the service again.
import { beforeEach, describe, expect, test } from 'bun:test'

import { ENGINE } from '@/mexerica/engine/report'
import { answered, MAKER, researchDeps } from '@/mexerica/research/test-doubles'

import { answerQuickQuestion, continueQuickQuestion } from './service'

import type { QuickQuestionDeps } from './service'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { ResearchRequest, ResearchService } from '@/mexerica/research/services'

const teamId = 'team-1'
const id = '0b6f4f7e-2f7a-4c55-9b4e-3f9f8c9d1a10'
const url = 'https://news.example.com/long'
/** Three parts of 8000 characters, give or take. */
const LONG = 'word '.repeat(4000)

const computer = {
  id: 'mine',
  provider: ENGINE,
  label: 'My AI',
  local: {
    ownerUserId: MAKER,
    online: true,
    signedIn: true,
    engine: { kind: 'card', models: ['model-a'] },
  },
} as unknown as LocalRuntimeInstance

let research: ReturnType<typeof researchDeps>
let member: boolean
let deps: QuickQuestionDeps

/** Firecrawl or Exa finding one page, whose text is `text`. */
const serving =
  (text: string, contentType = 'text/html') =>
  (req: ResearchRequest) => {
    if (req.url.endsWith('/scrape'))
      return answered({ success: true, data: { markdown: text, metadata: { url, contentType } } })
    if (req.url.endsWith('/contents')) return answered({ results: [{ title: 'Page', url, text }] })
    if (req.url.includes('exa')) return answered({ results: [{ title: 'Page', url }] })

    return answered({ success: true, data: { web: [{ title: 'Page', url }] } })
  }

const use = async (service: ResearchService, text = LONG, contentType?: string) => {
  await research.choices.setActive(MAKER, service)
  research.state.answer = serving(text, contentType)
}

beforeEach(async () => {
  research = researchDeps()
  member = true
  deps = {
    member: () => Promise.resolve(member),
    runtimes: () => Promise.resolve([computer]),
    endpoint: () =>
      Promise.resolve({ url: 'wss://runtime.invalid', authKey: 'transport', runtimeId: 'mine' }),
    mayTry: () => Promise.resolve(true),
    claim: () => Promise.resolve(true),
    research: () => research.deps,
    answer: async ({ text }) => {
      await text()

      return 'Answer [1].'
    },
    timeoutMs: 10_000,
  }
  await use('exa')
})

const ask = async () => {
  const request = {
    teamId,
    id,
    runtimeId: 'mine',
    question: 'What is in it?',
    locale: 'en',
    search: true,
  }
  const [source] = (await answerQuickQuestion(MAKER, request, new AbortController().signal, deps))
    .sources

  return source!
}
const rest = (continuation: string, over: Partial<{ teamId: string; id: string }> = {}) =>
  continueQuickQuestion(MAKER, { teamId, id, url, continuation, ...over }, deps)
const gone = { code: 'research_continuation_unavailable', status: 409 }

describe('the rest of a partial reading', () => {
  for (const service of ['exa', 'firecrawl'] as const)
    test(`comes part by part with no new call to ${service}`, async () => {
      await use(service)
      const source = await ask()

      expect(source.reading).toBe('partial')
      const paid = research.calls.length
      const spent = [...research.days.values()]
      const parts = []
      let next = source.next

      while (next) {
        const part = await rest(next)

        parts.push(part)
        next = part.next
      }

      expect(parts.map(({ reading }) => reading)).toEqual(['partial', 'consulted'])
      expect(parts.every(({ text }) => text.length > 0)).toBe(true)
      expect(research.calls).toHaveLength(paid)
      expect([...research.days.values()]).toEqual(spent)
      expect(research.metered).toHaveLength(paid)
    })

  test('a PDF cut by the service stays partial to the last part', async () => {
    await use('firecrawl', LONG, 'application/pdf')
    const first = await rest((await ask()).next!)
    const last = await rest(first.next!)

    expect(last).not.toHaveProperty('next')
    expect(last.reading).toBe('partial')
  })

  test('a short page or a cut one with nothing left has no next', async () => {
    await use('firecrawl', 'Short.', 'application/pdf')

    expect(await ask()).toMatchObject({ reading: 'partial' })
    expect(await ask()).not.toHaveProperty('next')
  })

  test('expires after a few minutes', async () => {
    const { next } = await ask()
    const paid = research.calls.length

    research.state.now = new Date(research.state.now.getTime() + 6 * 60_000)
    await expect(rest(next!)).rejects.toMatchObject(gone)
    expect(research.calls).toHaveLength(paid)
  })

  test('belongs to one person, team, question and page', async () => {
    const { next } = await ask()
    const paid = research.calls.length
    const other = '64b5f1c2e4b0a1d2c3e4f502'

    await expect(rest(next!, { teamId: 'team-2' })).rejects.toMatchObject(gone)
    await expect(rest(next!, { id: crypto.randomUUID() })).rejects.toMatchObject(gone)
    await expect(
      continueQuickQuestion(MAKER, { teamId, id, url: `${url}2`, continuation: next! }, deps),
    ).rejects.toMatchObject(gone)
    // With a working key of their own, someone else still finds nothing.
    await expect(
      continueQuickQuestion(other, { teamId, id, url, continuation: next! }, deps),
    ).rejects.toMatchObject(gone)
    expect(research.calls).toHaveLength(paid)
  })

  for (const [name, code, change] of [
    [
      'a replaced key',
      'research_continuation_unavailable',
      () => research.keys.set('exa', { ...research.keys.get('exa')!, revision: 'new' }),
    ],
    ['a removed key', 'research_key_missing', () => research.keys.delete('exa')],
    [
      'another service',
      'research_continuation_unavailable',
      () => research.choices.setActive(MAKER, 'firecrawl'),
    ],
    ['no service', 'research_off', () => research.choices.setActive(MAKER, null)],
  ] as const)
    test(`is gone with ${name}, and calls nothing`, async () => {
      const { next } = await ask()
      const paid = research.calls.length

      await change()
      await expect(rest(next!)).rejects.toMatchObject({ code })
      expect(research.calls).toHaveLength(paid)
    })

  test('is not found outside the team', async () => {
    const { next } = await ask()

    member = false
    await expect(rest(next!)).rejects.toMatchObject({ status: 404 })
  })
})
