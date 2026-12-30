// Web research in Settings, on a Bot and in the chat, rendered for each answer with made-up data.
import assert from 'node:assert/strict'

import { afterEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const stored = new Map([['nuphos.locale', 'en']])

Object.assign(globalThis, {
  window: Object.assign(new Window(), {
    api: new Proxy(
      { apiUrlSync: () => 'https://research.example.test' },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { researchKey, researchStateKey } = await import('./use-research')
const { ResearchSettingsSection } = await import('./ResearchSettingsSection')
const { BotResearchSection } = await import('./BotResearchSection')
const { ResearchSourcesCard } = await import('./ResearchSourcesCard')

const USER = 'user-1'
const TEAM = 'team-1'
const BOT = 'bot-1'
const offer = { services: ['exa', 'firecrawl'], callsPerTurn: 10, callsPerDay: 50 }
const key = (provider: string, status = 'ok') => ({
  provider,
  last4: 'k9q2',
  status,
  checkedAt: '',
})
const both = {
  active: 'exa',
  keys: [key('exa'), key('firecrawl')],
  bots: { exa: [BOT], firecrawl: [] },
}

function settle(state: object, offered: object | null = offer) {
  queryClient.setQueryData([...researchKey(USER), 'offer'], offered)
  queryClient.setQueryData(researchStateKey(USER), state)
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), [
    { sessionId: BOT, title: 'Support Bot', avatar: 'a', isOwner: true },
    { sessionId: 'other', title: 'Not mine', avatar: 'a', isOwner: false },
  ])
}

function settings(state: object, offered: object | null = offer) {
  settle(state, offered)

  return renderToStaticMarkup(
    createElement(ResearchSettingsSection, { userId: USER, teamId: TEAM }),
  )
}

function ofBot(state: object, owned = true) {
  settle(state)

  return renderToStaticMarkup(
    createElement(
      CurrentUserContext.Provider,
      { value: { id: USER } as never },
      createElement(BotResearchSection, { bot: BOT, owned }),
    ),
  )
}

const switchOf = (html: string, name: string) =>
  new RegExp(`aria-checked="(true|false)" aria-label="${name} for this Agent"( disabled="")?`).exec(
    html,
  )

afterEach(() => queryClient.clear())

describe('the settings', () => {
  test('a server without the offer shows nothing', () => {
    assert.equal(settings(both, null), '')
  })

  test('with both keys saved only one is in use, and only my Bots are listed', () => {
    const html = settings(both)

    assert.equal(html.match(/In use/g)?.length, 1)
    assert.match(html, /aria-pressed="true"[^>]*>Support Bot/)
    assert.match(html, /aria-pressed="false"[^>]*>Support Bot/)
    assert.doesNotMatch(html, /Not mine/)
    assert.match(html, /up to 10 searches and page reads per message, and 50 per day/)
  })

  test('with no key there is nothing to pick and no Bot to let in', () => {
    const html = settings({ active: null, keys: [], bots: { exa: [], firecrawl: [] } })

    assert.match(html, /Save a key below to pick a service/)
    assert.doesNotMatch(html, /Which Agents can use it/)
  })

  test('a key that stopped working is said, and the service is not shown as in use', () => {
    const html = settings({ ...both, keys: [key('exa', 'invalid'), key('firecrawl')] })

    assert.match(html, /The key of this service stopped working/)
    assert.doesNotMatch(html, /In use/)
  })
})

describe("a Bot's own settings", () => {
  test('say yes or no per service, and which one is in use', () => {
    const html = ofBot(both)

    assert.equal(switchOf(html, 'Exa')?.[1], 'true')
    assert.equal(switchOf(html, 'Firecrawl')?.[1], 'false')
    assert.match(html, /Not in use now/)
  })

  test('a Bot can always be taken out, but is not let into a service with no key', () => {
    const html = ofBot({ ...both, keys: [] })

    assert.equal(switchOf(html, 'Exa')?.[2], undefined)
    assert.equal(switchOf(html, 'Firecrawl')?.[2], ' disabled=""')
  })

  test("another person's Bot shows nothing", () => {
    assert.equal(ofBot(both, false), '')
  })
})

test('the sources in the chat link out, with their site and date', () => {
  const html = renderToStaticMarkup(
    createElement(ResearchSourcesCard, {
      found: {
        service: 'Exa',
        sources: [
          {
            title: 'A page',
            url: 'https://example.com/a',
            domain: 'example.com',
            date: '2026-12-01',
          },
        ],
      },
    }),
  )

  assert.match(html, /Sources from Exa: 1/)
  assert.match(html, /href="https:\/\/example\.com\/a" target="_blank" rel="noopener noreferrer"/)
  assert.match(html, /example\.com · Dec 1, 2026/)
})

test('reading labels appear by their links and legacy links have no extra label', () => {
  const html = renderToStaticMarkup(
    createElement(ResearchSourcesCard, {
      found: {
        service: 'Exa',
        sources: [
          {
            title: 'Found',
            url: 'https://example.com/1',
            domain: 'one.example.com',
            reading: 'found',
          },
          {
            title: 'Partial',
            url: 'https://example.com/2',
            domain: 'two.example.com',
            reading: 'partial',
          },
          {
            title: 'Read',
            url: 'https://example.com/3',
            domain: 'three.example.com',
            reading: 'consulted',
          },
          { title: 'Old', url: 'https://example.com/4', domain: 'four.example.com' },
        ],
      },
    }),
  )

  assert.match(html, /one\.example\.com · Found in search<\/span>/)
  assert.match(html, /two\.example\.com · Partial read<\/span>/)
  assert.match(html, /three\.example\.com · Page consulted<\/span>/)
  assert.match(html, /four\.example\.com<\/span>/)
})

test('an expired source warns beside its link and keeps the date the reply depended on', () => {
  const readAt = '2027-02-05T12:00:00.000Z'
  const validUntil = '2027-02-06T12:00:00.000Z'
  const render = (now: number) =>
    renderToStaticMarkup(
      createElement(ResearchSourcesCard, {
        now,
        found: {
          service: 'Mexerica',
          sources: [
            {
              title: 'Return terms',
              url: 'https://example.com/returns',
              domain: 'example.com',
              readAt,
              validUntil,
            },
            {
              title: 'Opening hours',
              url: 'https://example.com/hours',
              domain: 'example.com',
              readAt: validUntil,
              validUntil: '2027-02-07T12:00:00.000Z',
            },
          ],
        },
      }),
    )
  const before = render(Date.parse(validUntil) - 1)
  const atExpiry = render(Date.parse(validUntil))

  assert.doesNotMatch(before, /Source may be outdated/)
  assert.match(atExpiry, /Return terms.*Source may be outdated.*Opening hours/)
  assert.equal(atExpiry.match(/Source may be outdated/g)?.length, 2)
  assert.match(atExpiry, /href="https:\/\/example\.com\/returns"/)
  assert.match(atExpiry, /Last read:/)
})
