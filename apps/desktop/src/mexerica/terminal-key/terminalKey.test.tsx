import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { TerminalKeyState } from '../../../shared/mexerica/terminal-key'
import type { ComponentType } from 'react'

const calls: unknown[] = []
let state: TerminalKeyState = { found: [] }
let failSave = false

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (...args: unknown[]) => void calls.push(['toast', args[0]]) },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: { languages: ['en'], userAgent: 'node', platform: 'node', vendor: '' },
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
Object.assign(dom, {
  api: {
    mexericaTerminalKeyGet: () => Promise.resolve(state),
    mexericaTerminalKeySet: (allow: boolean) => {
      calls.push(['set', allow])
      if (failSave) return Promise.reject(new Error('nope'))
      state = { ...state, choice: allow ? 'allow' : 'deny' }

      return Promise.resolve(state)
    },
  },
})

const { TerminalKeyQuestion } = await import('./TerminalKeyQuestion')
const { TerminalKeySetting } = await import('./TerminalKeySetting')
const { createRoot } = await import('react-dom/client')
const found: TerminalKeyState['found'] = [
  { agent: 'claude-code', hosts: ['api.anthropic.com'] },
  { agent: 'pi', hosts: ['api.anthropic.com', 'api.openai.com'] },
]

/** Run with: cd apps/desktop && bun test src/mexerica/terminal-key/terminalKey.test.tsx */
async function render(
  next: TerminalKeyState,
  component: ComponentType<{ active: boolean }>,
  active = true,
) {
  state = next
  failSave = false
  calls.length = 0
  dom.document.body.innerHTML = ''
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(component, { active }))
    await Promise.resolve()
  })
  const click = (label: string) =>
    act(async () => {
      const button = [...dom.document.querySelectorAll('button')].find(
        (each) => each.textContent.trim() === label,
      )

      assert.ok(button, label)
      button.click()
      await new Promise((resolve) => setTimeout(resolve, 5))
    })

  return { click, text: () => dom.document.body.textContent, end: () => act(() => root.unmount()) }
}

test('the question names the agents, the addresses and who pays', async () => {
  const ui = await render({ found }, TerminalKeyQuestion)

  assert.match(ui.text(), /Claude Code, Pi \(api\.anthropic\.com, api\.openai\.com\)/u)
  assert.match(ui.text(), /The cost goes to your account/u)
  await ui.click('Use my key')
  assert.deepEqual(calls, [['set', true]])
  await ui.end()
})

test('a no is kept, once', async () => {
  const ui = await render({ found }, TerminalKeyQuestion)

  await ui.click("Don't use")
  assert.deepEqual(calls, [['set', false]])
  await ui.end()
})

test('an answer that could not be saved is said, not swallowed', async () => {
  const ui = await render({ found }, TerminalKeyQuestion)

  failSave = true
  await ui.click("Don't use")
  assert.deepEqual(calls.at(-1), ['toast', 'Could not save the terminal key setting'])
  await ui.end()
})

test('nothing is asked with an answer, without a key, or behind another screen', async () => {
  for (const [next, active] of [
    [{ found, choice: 'deny' }, true],
    [{ found, choice: 'allow' }, true],
    [{ found: [] }, true],
    [{ found }, false],
  ] as const) {
    const ui = await render(next, TerminalKeyQuestion, active)

    assert.doesNotMatch(ui.text(), /AI key/u)
    await ui.end()
  }
})

test('the setting shows once there is a key or an answer, and changes it', async () => {
  const none = await render({ found: [] }, TerminalKeySetting)

  assert.equal(none.text(), '')
  await none.end()
  const ui = await render({ found: [], choice: 'deny' }, TerminalKeySetting)
  const control = dom.document.querySelector('[role="switch"]')

  assert.equal(control?.getAttribute('aria-checked'), 'false')
  await act(async () => {
    ;(control as unknown as HTMLElement).click()
    await Promise.resolve()
  })
  assert.deepEqual(calls, [['set', true]])
  assert.equal(dom.document.querySelector('[role="switch"]')?.getAttribute('aria-checked'), 'true')
  await ui.end()
})
