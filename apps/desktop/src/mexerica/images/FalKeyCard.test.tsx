// The card a Bot's request for the fal.ai key draws, with made-up answers from the server.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const stored = new Map([['nuphos.locale', 'en']])
const page = new Window()
let asked: Record<string, unknown>[] = []
let grant: { botId: string; allowed: boolean; key: boolean; perDay: number } | null = null
let refuse = false
let offline = false

function answer(op: Record<string, unknown>) {
  asked.push(op)
  if (op.kind === 'grant')
    return offline ? Promise.reject(new Error('offline')) : Promise.resolve(grant)
  if (refuse) return Promise.reject(new Error('refused'))
  if (op.kind === 'saveKey') {
    grant = { ...grant!, key: true }

    return Promise.resolve({
      keys: [{ provider: 'fal', last4: 'k9q2', status: 'ok', checkedAt: '2026-12-21T00:00:00Z' }],
      bots: [],
    })
  }
  grant = { ...grant!, allowed: true }

  return Promise.resolve(grant)
}

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  window: Object.assign(page, {
    api: new Proxy(
      { apiUrlSync: () => 'https://images.example.test', mexericaImages: answer },
      { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
    ),
  }),
  document: page.document,
  HTMLElement: page.HTMLElement,
  HTMLInputElement: page.HTMLInputElement,
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { CardConversationContext, ConnectCardContext } =
  await import('../../components/agent/panel/connectCardContext')
const { KeyRequestCard } = await import('./FalKeyCard')
const { falGrantedReply } = await import('./use-fal-grant')

const PASTED = 'fixture-pasted-key'
let sent: string[] = []
let place: HTMLElement
let root: ReturnType<typeof createRoot>

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function show(name = 'FAL_KEY') {
  const card = createElement(KeyRequestCard, {
    toolCallId: 'c1',
    name,
    reason: 'For the video.',
    state: 'open' as const,
  })
  const ctx = {
    send: (text: string) => {
      sent.push(text)

      return true
    },
    dismiss: () => Promise.resolve(true),
  }

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'user-1' } as never },
          createElement(
            CardConversationContext.Provider,
            { value: { teamId: 'team-1', sessionId: 'bot-1', name: 'Nina' } },
            createElement(ConnectCardContext.Provider, { value: ctx }, card),
          ),
        ),
      ),
    ),
  )
  await settle()
}
const button = (label: string) =>
  [...place.querySelectorAll('button')].find((item) => item.textContent === label)

async function press(label: string) {
  await act(async () => button(label)?.click())
  await settle()
}
const changes = () => asked.filter(({ kind }) => kind !== 'grant')

beforeEach(() => {
  asked = []
  sent = []
  refuse = false
  offline = false
  grant = { botId: 'bot-1', allowed: false, key: true, perDay: 50 }
  place = page.document.createElement('div') as never
  page.document.body.append(place as never)
  root = createRoot(place)
})
afterEach(async () => {
  await act(async () => root.unmount())
  place.remove()
  queryClient.clear()
})

describe('a request for the fal.ai key', () => {
  test('with a key in Settings, asks only for a yes, and never for the key or the Vault', async () => {
    await show()
    assert.match(place.textContent!, /Let Nina use your fal\.ai key\?/)
    assert.equal(place.querySelector('input'), null)
    assert.match(
      place.textContent!,
      /only sends to fal\.ai the batches you approve on a card.*Up to 50 requests per day/,
    )
    assert.doesNotMatch(place.textContent!, /Vault/)
    await press('Allow use')
    assert.deepEqual(changes(), [
      { kind: 'setGrant', teamId: 'team-1', sessionId: 'bot-1', allowed: true },
    ])
    assert.deepEqual(sent, [falGrantedReply('FAL_KEY')])
    assert.match(sent[0]!, /^🔒 FAL_KEY saved to Settings.*fal_key_use/)
    assert.match(place.textContent!, /This Agent can use your fal\.ai key/)
  })

  test('with none, asks for it once, saves it in Settings and lets the Bot in', async () => {
    grant = { botId: 'bot-1', allowed: false, key: false, perDay: 50 }
    await show()
    assert.match(place.textContent!, /Nina needs your fal\.ai key/)
    assert.equal(button('Save and allow')?.disabled, true)
    const field = place.querySelector('input')!

    await act(async () => {
      Object.getOwnPropertyDescriptor(page.HTMLInputElement.prototype, 'value')!.set!.call(
        field,
        PASTED,
      )
      field.dispatchEvent(new page.Event('input', { bubbles: true }) as never)
    })
    await press('Save and allow')
    assert.deepEqual(changes(), [
      { kind: 'saveKey', key: PASTED },
      { kind: 'setGrant', teamId: 'team-1', sessionId: 'bot-1', allowed: true },
    ])
    assert.equal(sent.length, 1)
    assert.ok(!sent[0]!.includes(PASTED))
  })

  test('a yes the server refused tells the Bot nothing and stays open', async () => {
    refuse = true
    await show()
    await press('Allow use')
    assert.deepEqual(sent, [])
    assert.ok(button('Allow use'))
  })

  test('Not now lets nobody in', async () => {
    await show()
    await press('Not now')
    assert.deepEqual([changes(), sent], [[], []])
    assert.match(place.textContent!, /Dismissed/)
  })

  test('goes to the Vault on an older server, or where the Bot is not this person’s', async () => {
    grant = null
    await show()
    assert.match(place.textContent!, /Save to the Vault|Turn on the Vault/)
  })

  test('unread, it offers to try again and never the Vault, where the key would reach the Bot', async () => {
    offline = true
    queryClient.setDefaultOptions({ queries: { retry: false } })
    await show()
    assert.match(place.textContent!, /Could not check your fal\.ai key/)
    assert.equal(place.querySelector('input'), null)
    offline = false
    await press('Try again')
    assert.ok(button('Allow use'))
  })

  test('any other key still goes to the Vault, without asking about fal.ai', async () => {
    await show('OPENAI_API_KEY')
    assert.match(place.textContent!, /Save to the Vault|Turn on the Vault/)
    assert.deepEqual(asked, [])
  })
})
