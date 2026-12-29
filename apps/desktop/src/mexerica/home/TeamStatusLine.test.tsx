import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeOperation, HomeResponse } from './contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'u1' }) }))

const asked: { teamId: string; op: HomeOperation }[] = []
let answer: (op: HomeOperation) => Promise<HomeResponse>

Object.assign(dom, {
  api: {
    mexericaHome: (teamId: string, op: HomeOperation) => {
      asked.push({ teamId, op })

      return answer(op)
    },
  },
})

const { TeamStatusLine } = await import('./TeamStatusLine')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40))
  })

const summary = {
  asOf: new Date().toISOString(),
  windowStart: new Date(Date.now() - 7 * 86_400_000).toISOString(),
  windowDays: 7,
  facts: { questionsWaitingForYou: 2, tasksDone: 1 },
}

beforeEach(() => {
  asked.length = 0
  dom.document.body.innerHTML = ''
  queryClient.clear()
  answer = () => Promise.resolve({ ok: true, value: summary })
})

async function mount(teamId = 't1') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(TeamStatusLine, { teamId })))
  await settle()

  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

test('renders the sentence and the seal the server facts give, in a live region', async () => {
  const view = await mount()
  const section = view.container.querySelector('section')

  assert.equal(section?.getAttribute('aria-label'), 'Summary of Agent conversations')
  assert.equal(section?.querySelector('h2')?.textContent, 'Summary of Agent conversations')
  assert.ok(
    view.container
      .querySelector('[aria-live="polite"]')
      ?.textContent?.includes('Now: 2 questions waiting for you.'),
  )
  assert.ok(view.container.textContent?.includes('Last 7 days: 1 job done.'))
  assert.ok(
    view.container.textContent?.includes(
      "From this team's conversations you can open · updated at",
    ),
  )
  assert.deepEqual(
    asked.map((entry) => entry.op.kind),
    ['statusSummary'],
  )
  await view.unmount()
})

test('an old server (404) shows nothing and throws nothing', async () => {
  answer = () => Promise.resolve({ ok: false, status: 404, message: 'Not found' })
  const view = await mount()

  assert.equal(view.container.textContent, '')
  assert.equal(view.container.querySelector('section'), null)
  await view.unmount()
})

test('a failed request shows nothing and throws nothing', async () => {
  answer = () => Promise.resolve({ ok: false, status: 500, message: 'Failed' })
  const view = await mount()

  assert.equal(view.container.textContent, '')
  await view.unmount()
})

test('while loading it reserves the height with a hidden placeholder', async () => {
  answer = () => new Promise<HomeResponse>(() => undefined)
  const view = await mount()
  const placeholder = view.container.firstElementChild as HTMLElement | null

  assert.equal(placeholder?.getAttribute('aria-hidden'), 'true')
  assert.equal(view.container.querySelector('section'), null)
  await view.unmount()
})

test('only the new endpoint is asked, for the signed-in viewer’s team', async () => {
  const view = await mount('team-demo')

  assert.deepEqual(asked, [{ teamId: 'team-demo', op: { kind: 'statusSummary' } }])
  await view.unmount()
})

test('a refusal (access lost) hides the line and drops the count it showed', async () => {
  const view = await mount('t1')

  assert.ok(view.container.textContent?.includes('Now: 2 questions waiting for you.'))
  answer = () => Promise.resolve({ ok: false, status: 403, message: 'Forbidden' })
  await act(() => queryClient.refetchQueries())
  await settle()

  assert.equal(view.container.querySelector('section'), null)
  assert.equal(
    queryClient
      .getQueryCache()
      .findAll()
      .some((query) => query.state.data !== null && query.state.data !== undefined),
    false,
  )
  await view.unmount()
})

test('another team starts from its own answer, never from the earlier team’s count', async () => {
  const first = await mount('t1')

  await first.unmount()
  await settle()
  assert.equal(queryClient.getQueryCache().findAll().length, 0)

  answer = () => new Promise<HomeResponse>(() => undefined)
  const second = await mount('t2')

  assert.equal(second.container.querySelector('section'), null)
  assert.deepEqual(
    asked.map((entry) => entry.teamId),
    ['t1', 't2'],
  )
  await second.unmount()
})
