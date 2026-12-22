import { beforeEach, describe, expect, test } from 'bun:test'

import { researchToolModuleWith } from './module'
import { answered, BOT, MAKER, makerTurn, researchDeps, secretOf } from './test-doubles'

import type { ResearchService } from './services'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

let world = researchDeps()

const pick = async (service: ResearchService | null) => world.choices.setActive(MAKER, service)
const allow = async (service: ResearchService, allowed = true) =>
  world.choices.allowBot(MAKER, service, BOT.sessionId, allowed)
const listed = async (ctx = makerTurn()) =>
  (await researchToolModuleWith(ctx, world.deps)).definitions.map(
    (definition) => (definition as { name: string }).name,
  )

async function use(
  tool: 'research_search' | 'research_read_page',
  args: Record<string, unknown>,
  ctx: PreviewToolContext = makerTurn(),
) {
  const handler = (await researchToolModuleWith(ctx, world.deps)).handlers(ctx)[tool]

  if (!handler) return { failed: true, text: 'no tool' }
  const result = await handler(args)

  return {
    failed: result.isError === true,
    text: result.content.map((part) => ('text' in part ? part.text : '')).join(''),
  }
}
const search = (ctx?: PreviewToolContext) => use('research_search', { query: 'solar panels' }, ctx)

beforeEach(async () => {
  world = researchDeps()
  await pick('exa')
  await allow('exa')
})

describe('which Bots get the tools', () => {
  test('one let into the service in use, with a working key', async () => {
    expect(await listed()).toEqual(['research_search', 'research_read_page'])
  })

  test('none with nothing in use, even with both keys saved', async () => {
    await pick(null)

    expect(await listed()).toEqual([])
    expect((await search()).text).toStartWith('research_off')
    expect(world.calls).toEqual([])
  })

  test('none let only into the other service', async () => {
    await pick('firecrawl')

    expect(await listed()).toEqual([])
    expect((await search()).text).toStartWith('research_not_allowed')
    expect(world.calls).toEqual([])
  })

  test('none once the key is gone or refused', async () => {
    const key = world.keys.get('exa')!

    world.keys.set('exa', { ...key, status: 'invalid' })
    expect(await listed()).toEqual([])
    world.keys.delete('exa')
    expect(await listed()).toEqual([])
    expect((await search()).text).toStartWith('research_key_missing')
    expect(world.calls).toEqual([])
  })

  test('nothing from the moment its maker asks to delete the account', async () => {
    world.state.leaving = true
    expect(await listed()).toEqual([])
    expect((await search()).text).toStartWith('research_off')
    expect(world.calls).toEqual([])
  })

  test('nothing with the server switch off, outside a Bot, or for someone else', async () => {
    expect(await search(makerTurn({ sessionId: 'a-task' }))).toMatchObject({ text: 'no tool' })
    expect(await search(makerTurn({ userId: 'teammate' }))).toMatchObject({ text: 'no tool' })
    world.state.settings = { ...world.state.settings, enabled: false }
    expect(await search()).toMatchObject({ text: 'no tool' })
  })
})

describe("whose turns may research: only the maker's own", () => {
  test.each([
    ['an automation', { turnOrigin: 'trigger' as const }],
    ['a delegation', { turnHuman: undefined }],
    ["a teammate's conversation", { conversationOwnerUserId: 'teammate' }],
    ['no turn running', { turnKey: undefined }],
    ['an earlier turn', { callerTurnKey: 'turn-0' }],
  ])('%s is refused before anything is sent', async (_name, overrides) => {
    expect((await search(makerTurn(overrides))).text).toStartWith('research_owner_only')
    expect(world.calls).toEqual([])
  })

  test("the maker's own post in the private chat passes", async () => {
    world.deps.ownerPost = () => Promise.resolve(true)

    expect((await search(makerTurn({ turnOrigin: 'trigger' }))).failed).toBe(false)
  })
})

describe('a search', () => {
  test('goes to the service in use and brings its sources, without private addresses', async () => {
    const { text, failed } = await use('research_search', { query: 'solar', count: 3, days: 7 })

    expect(failed).toBe(false)
    expect(JSON.parse(text)).toMatchObject({
      service: 'Exa',
      query: 'solar',
      sources: [
        {
          title: 'First',
          url: 'https://news.example.com/first',
          domain: 'news.example.com',
          snippet: 'One excerpt. Another.',
          date: '2026-12-19',
        },
      ],
    })
    expect(text).not.toContain('127.0.0.1')
    expect(world.calls).toHaveLength(1)
    expect(world.calls[0]).toMatchObject({ url: 'https://api.exa.ai/search', method: 'POST' })
    expect(JSON.parse(world.calls[0]!.body!)).toEqual({
      query: 'solar',
      type: 'auto',
      numResults: 3,
      startPublishedDate: '2026-12-14T12:00:00.000Z',
      contents: { highlights: { maxCharacters: 400 } },
    })
    expect(world.metered).toMatchObject([{ provider: 'exa', keySource: 'own', ok: true }])
  })

  test('leaves out a date that is not a real day, and keeps the source', async () => {
    for (const publishedDate of ['2026-13-01', '2026-02-30T00:00:00Z', 'yesterday', '']) {
      world.state.answer = () =>
        answered({ results: [{ title: 'A', url: 'https://example.com/a', publishedDate }] })
      const { sources } = JSON.parse((await search()).text) as { sources: object[] }

      expect(sources).toHaveLength(1)
      expect(sources[0]).not.toHaveProperty('date')
    }
  })

  test('on Firecrawl asks for results only', async () => {
    await pick('firecrawl')
    await allow('firecrawl')

    expect(JSON.parse((await search()).text)).toMatchObject({
      service: 'Firecrawl',
      sources: [{ title: 'Page', url: 'https://docs.example.org/a', snippet: 'About it' }],
    })
    expect(world.calls.map(({ url }) => url)).toEqual(['https://api.firecrawl.dev/v2/search'])
    expect(JSON.parse(world.calls[0]!.body!)).toEqual({
      query: 'solar panels',
      limit: 5,
      sources: [{ type: 'web' }],
    })
  })

  test('never shows the key to the Bot, whatever the service answers', async () => {
    const key = secretOf('exa')

    for (const answer of [
      answered({ error: `bad key ${key}` }, 401),
      answered({ error: key }, 500),
      answered(key),
    ]) {
      world.state.answer = () => answer
      world.keys.set('exa', { ...world.keys.get('exa')!, status: 'ok' })
      expect((await search()).text).not.toContain(key)
    }
  })

  test('refuses a query that holds a key, and sends nothing', async () => {
    const query = ['what is ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_')

    expect((await use('research_search', { query })).text).toStartWith('research_secret')
    expect(world.calls).toEqual([])
  })
})

describe('reading a page', () => {
  test('brings the text and its source', async () => {
    world.state.answer = () =>
      answered({
        results: [{ title: 'A page', url: 'https://news.example.com/a', text: 'The text.' }],
      })
    const { text } = await use('research_read_page', { url: 'https://news.example.com/a' })

    expect(JSON.parse(text)).toMatchObject({
      service: 'Exa',
      text: 'The text.',
      truncated: false,
      sources: [{ title: 'A page', url: 'https://news.example.com/a' }],
    })
    expect(world.calls[0]!.url).toBe('https://api.exa.ai/contents')
  })

  test('on Firecrawl stops a long PDF and keeps the page out of its cache', async () => {
    await pick('firecrawl')
    await allow('firecrawl')
    world.state.answer = () =>
      answered({
        success: true,
        data: { markdown: '# Hi', metadata: { title: 'Hi', url: 'https://a.example/x' } },
      })

    expect(
      JSON.parse((await use('research_read_page', { url: 'https://a.example/x' })).text),
    ).toMatchObject({ service: 'Firecrawl', text: '# Hi' })
    expect(JSON.parse(world.calls[0]!.body!)).toMatchObject({
      parsers: [{ type: 'pdf', maxPages: 10 }],
      storeInCache: false,
    })
  })

  test.each([
    'http://localhost:3000/',
    'http://10.0.0.8/',
    'https://person:pass@site.example/',
    'https://blocked.example/x',
  ])('refuses %s and sends nothing', async (url) => {
    expect((await use('research_read_page', { url })).text).toStartWith('research_url_blocked')
    expect(world.calls).toEqual([])
  })

  test('says when the service could not read it', async () => {
    world.state.answer = () => answered({ results: [], statuses: [{ status: 'error' }] })

    expect((await use('research_read_page', { url: 'https://a.example/' })).text).toStartWith(
      'research_page_unreadable',
    )
  })
})

describe('no second way out', () => {
  test.each([
    [401, 'research_key_invalid'],
    [402, 'research_no_credit'],
    [403, 'research_refused'],
    [429, 'research_limited'],
    [500, 'research_unavailable'],
  ])('a %i calls no other service', async (status, code) => {
    await allow('firecrawl')
    world.state.answer = () => answered({}, status)

    expect((await search()).text).toStartWith(code)
    expect(world.calls.map(({ url }) => url)).toEqual(['https://api.exa.ai/search'])
    expect(world.keys.get('exa')!.status).toBe(status === 401 ? 'invalid' : 'ok')
  })

  test('nor does a service that does not answer', async () => {
    await allow('firecrawl')
    world.state.answer = () => ({
      ok: false,
      code: 'websearch_timeout',
      reason: 'Request timed out',
      sentNetworkRequest: true,
    })

    expect((await search()).text).toStartWith('research_unavailable')
    expect(world.calls).toHaveLength(1)
  })
})

describe('a change during the turn', () => {
  beforeEach(async () => {
    await allow('firecrawl')
    expect((await search()).failed).toBe(false)
  })

  test('stops the next calls of that turn, and the next turn uses the new service', async () => {
    await pick('firecrawl')

    expect((await search()).text).toStartWith('research_changed')
    expect(world.calls).toHaveLength(1)
    expect((await search(makerTurn({ turnKey: 'turn-2' }))).failed).toBe(false)
    expect(world.calls[1]!.url).toBe('https://api.firecrawl.dev/v2/search')
  })

  test('stops them too when it is changed back', async () => {
    await pick('firecrawl')
    await pick('exa')

    expect((await search()).text).toStartWith('research_changed')
    expect(world.calls).toHaveLength(1)
  })

  test('taking the Bot out stops them', async () => {
    await allow('exa', false)

    expect((await search()).text).toStartWith('research_not_allowed')
    expect(world.calls).toHaveLength(1)
  })
})

describe('the limits', () => {
  test('a turn stops at its limit', async () => {
    for (let call = 0; call < 5; call++) expect((await search()).failed).toBe(false)

    expect((await search()).text).toStartWith('research_turn_limit')
    expect(world.calls).toHaveLength(5)
  })

  test('a Bot stops at its limit for the day, across turns', async () => {
    for (let call = 0; call < 8; call++)
      expect((await search(makerTurn({ turnKey: `t${String(call)}` }))).failed).toBe(false)

    expect((await search(makerTurn({ turnKey: 'last' }))).text).toStartWith('research_daily_limit')
    expect(world.calls).toHaveLength(8)
  })

  test('a call the service refused gives the day back; one it may have run does not', async () => {
    const day = `${BOT.sessionId}:2026-12-21`

    world.state.answer = () => answered({}, 429)
    await search()
    expect(world.days.get(day)).toBe(0)
    world.state.answer = () => answered({}, 500)
    await search()
    expect(world.days.get(day)).toBe(1)
  })
})
