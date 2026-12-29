import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { GithubAccountRulesView } from './contract'

const ANA = '64b5f1c2e4b0a1d2c3e4f5a1'
const ACME = '64b5f1c2e4b0a1d2c3e4f5a2'

const view = (overrides: Partial<GithubAccountRulesView> = {}): GithubAccountRulesView => ({
  rules: {
    enabled: true,
    defaultConnectionId: ANA,
    exceptions: [{ scope: 'owner', target: 'acme', connectionId: ACME }],
    revision: 3,
  },
  accounts: [
    { id: ANA, login: 'ana-souza', status: 'connected' },
    { id: ACME, login: 'acme-labs', status: 'connected' },
  ],
  status: { default: 'ok', exceptions: ['ok'] },
  ...overrides,
})

let answer: GithubAccountRulesView | null = view()
let failure: unknown = null
let writeFailure: unknown = null
const writes: unknown[] = []

mock.module('../../api', () => ({
  api: {
    atlasGithubAccountRules: () => {
      if (failure) return Promise.reject(failure)

      return Promise.resolve(answer)
    },
    atlasWriteGithubAccountRules: (_team: string, input: unknown) => {
      writes.push(input)
      if (writeFailure) return Promise.reject(writeFailure)
      const next = {
        ...(answer ?? view()),
        rules: { ...(input as GithubAccountRulesView['rules']), revision: 4 },
      }

      answer = next

      return Promise.resolve(next)
    },
  },
}))

mock.module('../../components/ui/toast', () => ({
  toast: { error: () => null, apiError: () => null, success: () => null },
}))

await import('../../i18n')
const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  PointerEvent: dom.PointerEvent,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { GithubAccountRules } = await import('./GithubAccountRules')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const wait = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function render() {
  queryClient.clear()
  writes.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(GithubAccountRules, { teamId: 'team-1' })))
  await act(wait)

  return {
    container,
    text: () => container.textContent ?? '',
    unmount: () => act(() => root.unmount()),
  }
}

const staleWarning =
  'Reconnect this account or pick another. Until then, the Agent asks which one to use.'

test('renders nothing when the server answers 404', async () => {
  failure = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ code: 'route_not_found', message: 'No route' })}`,
  )
  answer = null
  const rendered = await render()

  assert.equal(rendered.text(), '')
  assert.equal(rendered.container.querySelector('section'), null)
  await rendered.unmount()
  failure = null
})

test('shows the stale warning for an account that needs reconnecting', async () => {
  failure = null
  answer = view({
    rules: {
      enabled: true,
      defaultConnectionId: ACME,
      exceptions: [],
      revision: 1,
    },
    accounts: [
      { id: ANA, login: 'ana-souza', status: 'connected' },
      { id: ACME, login: 'acme-labs', status: 'reconnect_required' },
    ],
    status: { default: 'stale', exceptions: [] },
  })
  const rendered = await render()

  assert.ok(rendered.text().includes('Which account to use'))
  assert.ok(rendered.text().includes(staleWarning))
  await rendered.unmount()
})

test('save is disabled until a change and sends the body with the shown revision', async () => {
  answer = view()
  const rendered = await render()
  const save = [...rendered.container.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Save rules',
  )

  assert.ok(save)
  assert.equal((save as HTMLButtonElement).disabled, true)
  const toggle = rendered.container.querySelector('[role="switch"]')

  assert.ok(toggle)
  await act(async () => {
    ;(toggle as HTMLElement).click()
    await wait()
  })
  assert.equal((save as HTMLButtonElement).disabled, false)
  await act(async () => {
    ;(save as HTMLElement).click()
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  assert.deepEqual(writes, [
    {
      enabled: false,
      defaultConnectionId: ANA,
      exceptions: [{ scope: 'owner', target: 'acme', connectionId: ACME }],
      revision: 3,
    },
  ])
  await rendered.unmount()
})

test('a save refused because the rules changed keeps the unsaved edits', async () => {
  answer = view()
  writeFailure = new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({ code: 'github_account_rules_conflict', message: 'x' })}`,
  )
  const rendered = await render()
  const toggle = rendered.container.querySelector('[role="switch"]') as HTMLElement

  await act(async () => {
    toggle.click()
    await wait()
  })
  answer = view({ rules: { ...view().rules, revision: 9 } })
  const save = [...rendered.container.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Save rules',
  ) as HTMLElement

  await act(async () => {
    save.click()
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
  assert.equal(writes.length, 1)
  assert.equal(
    rendered.container.querySelector('[role="switch"]')?.getAttribute('aria-checked'),
    'false',
  )
  await rendered.unmount()
  writeFailure = null
})
