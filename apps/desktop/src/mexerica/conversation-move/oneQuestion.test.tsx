import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

// A Bot's chat, its details and Edit Agent show the picker of the same conversation at once. Two
// dialogs would hide each other from a screen reader (MEP-3188).

const passthrough = ({ children }: { children?: ReactNode }) => createElement('div', null, children)

mock.module('../../components/ui/menu', () => ({
  Menu: passthrough,
  MenuTrigger: passthrough,
  MenuContent: () => null,
  MenuItem: passthrough,
  MenuSeparator: () => null,
  MenuSubmenu: passthrough,
  MenuSubmenuTrigger: passthrough,
}))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => null }))
mock.module('../../hooks/useAgentUpdates', () => ({ useAgentUpdates: () => new Map() }))
mock.module('../../views/settings/useAgentDevices', () => ({
  useAgentDevices: () => ({ list: null, error: false }),
}))
mock.module('../../components/agent/panel/usePickerFixes', () => ({
  usePickerFixes: () => ({ fixes: {}, dialogs: null }),
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis) && !(key in browser)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { RuntimeSelector } = await import('../../components/agent/panel/RuntimeSelector')

let moved = 0
const confirm = {
  id: 'team:bot',
  title: 'Move to the other computer?',
  description: 'Changes stay behind.',
  confirmLabel: 'Move',
  onConfirm: () => {
    moved++
  },
  onCancel: () => {},
}
const picker = (key: string) =>
  createElement(RuntimeSelector, { key, teamId: 'team', value: null, confirm })
const questions = () => [...document.querySelectorAll('[role="alertdialog"]')]

test('pickers of one conversation ask once, and the next one takes over', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () => root.render([picker('chat'), picker('details')]))
  assert.equal(questions().length, 1)
  assert.equal(questions()[0]!.closest('[aria-hidden="true"]'), null)

  await act(async () => root.render([picker('details')]))
  assert.equal(questions().length, 1)

  const move = [...questions()[0]!.querySelectorAll('button')].find((b) => b.textContent === 'Move')

  await act(async () => move!.click())
  assert.equal(moved, 1)
  await act(async () => root.unmount())
})
