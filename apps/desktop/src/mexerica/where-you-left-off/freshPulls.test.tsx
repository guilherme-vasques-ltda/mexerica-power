import assert from 'node:assert/strict'

import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const asked: string[][] = []
let answer: () => Promise<unknown>
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.assign(dom, {
  api: {
    agentGetSessionResources: (...of: string[]) => {
      asked.push(of)

      return answer()
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { WhereYouLeftOffCard } = await import('./WhereYouLeftOffCard')

let page: HTMLElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  asked.length = 0
  page = document.createElement('div')
  document.body.append(page)
  root = createRoot(page)
})

afterEach(async () => {
  await act(() => root.unmount())
  page.remove()
})

async function show(sessionId: string, until: () => unknown) {
  await act(() =>
    root.render(
      createElement(WhereYouLeftOffCard, {
        brief: { fresh: ['a2'], more: false, asks: 0 },
        replies: true,
        pulls: { teamId: 't1', sessionId, since: Date.now() - 60 * 60_000 },
        onFirstFresh: () => {},
        onAsk: () => {},
        onDismiss: () => {},
      }),
    ),
  )
  for (let tries = 0; tries < 100 && !until(); tries += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
}

test('a pull request merged while away gets its own line, read once', async () => {
  answer = async () => ({
    canManage: true,
    resources: [
      {
        id: 'p1',
        provider: 'github',
        title: 'Close November',
        url: 'https://github.com/a/b/pull/7',
        state: 'merged',
        number: 7,
        linkedAt: new Date(0).toISOString(),
        mergedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      },
    ],
  })
  const line = () => page.querySelector('[title="Close November"]')

  await show('s1', line)

  assert.equal(line()?.textContent, '#7 · Pull request merged · 10 mins ago')
  assert.deepEqual(asked, [['s1', 't1']])
})

test('without an answer, the card stays without the line', async () => {
  answer = () => Promise.reject(new Error('404'))
  await show('s2', () => asked.length)
  assert.match(page.textContent ?? '', /1 new reply/)
  assert.doesNotMatch(page.textContent ?? '', /#/)
})
