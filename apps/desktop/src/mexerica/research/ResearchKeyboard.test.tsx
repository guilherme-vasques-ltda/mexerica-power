// Web research by keyboard: the control just used keeps the focus while its change is saved.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'

const USER = 'user-1'
const TEAM = 'team-1'
const BOT = 'bot-1'
const key = (provider: string) => ({ provider, last4: 'k9q2', status: 'ok', checkedAt: '' })
const offer = { services: ['exa', 'firecrawl'], callsPerTurn: 10, callsPerDay: 50 }
const both = {
  active: 'exa',
  keys: [key('exa'), key('firecrawl')],
  bots: { exa: [BOT], firecrawl: [] },
}
const withoutExa = { active: null, keys: [key('firecrawl')], bots: { exa: [], firecrawl: [] } }

let saved: object = both
let asked: { kind: string }[] = []
let answer: (state: object) => void = () => {}
const dom = new Window()

Object.assign(dom, {
  SyntaxError,
  api: new Proxy(
    {
      apiUrlSync: () => 'https://research.example.test',
      mexericaResearch: (op: { kind: string }) => {
        if (op.kind === 'offer') return Promise.resolve({ research: offer })
        if (op.kind === 'state') return Promise.resolve(saved)
        asked.push(op)

        return new Promise((resolve) => {
          answer = resolve
        })
      },
    },
    { get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})) },
  ),
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
dom.localStorage.setItem('nuphos.locale', 'en')

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { researchKey, researchStateKey } = await import('./use-research')
const { ResearchSettingsSection } = await import('./ResearchSettingsSection')
const { BotResearchSection } = await import('./BotResearchSection')

let root: Root
const box = document.createElement('div')

document.body.append(box)

const settings = createElement(ResearchSettingsSection, { userId: USER, teamId: TEAM })
const ofBot = createElement(
  CurrentUserContext.Provider,
  { value: { id: USER } as never },
  createElement(BotResearchSection, { bot: BOT, owned: true }),
)

async function show(screen: ReactNode) {
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity, retry: false } })
  queryClient.setQueryData([...researchKey(USER), 'offer'], offer)
  queryClient.setQueryData(researchStateKey(USER), both)
  queryClient.setQueryData(researchKey(USER), both.keys)
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), [
    { sessionId: BOT, title: 'Support Bot', avatar: 'a', isOwner: true },
  ])
  await act(async () => root.render(screen))
}

/** Focuses the first control that matches and presses it, as Space or Enter does. */
async function press(selector: string, text = '') {
  const control = [...box.querySelectorAll<HTMLElement>(selector)].find((one) =>
    (one.textContent ?? '').includes(text),
  )

  assert.ok(control, `no ${selector} ${text}`)
  await act(async () => {
    control.focus()
    control.click()
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

  return control
}

const settle = (state: object) =>
  act(async () => {
    saved = state
    answer(state)
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

beforeEach(() => {
  asked = []
  saved = both
  root = createRoot(box)
})
afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
})

for (const [name, screen, selector, text] of [
  ['letting a Bot in', settings, 'button[aria-pressed]', 'Support Bot'],
  ["a Bot's own switch", ofBot, '[role=switch]', ''],
  ['testing a key', settings, 'button', 'Test'],
] as const) {
  test(`${name} keeps the focus and takes one press at a time`, async () => {
    await show(screen)
    const control = await press(selector, text)

    assert.equal((control as HTMLButtonElement).disabled, false)
    assert.ok(document.activeElement === control)
    await act(async () => control.click())
    assert.equal(asked.length, 1)
    await settle(both)
    assert.ok(document.activeElement === control)
  })
}

test('removing a key moves the focus to its field, since the button goes away', async () => {
  await show(settings)
  const button = await press('button', 'Remove')

  assert.ok(document.activeElement === button)
  await settle(withoutExa)
  assert.equal(button.isConnected, false)
  assert.ok(document.activeElement === box.querySelector('input[type=password]'))
})
