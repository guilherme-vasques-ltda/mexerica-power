import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const calls: unknown[][] = []
let failSave = false
let supported = true

mock.module('../../api', () => ({
  api: {
    mexericaTerminalLinksGet: async () => ({ enabled: true, supported }),
    mexericaTerminalLinksSet: async (enabled: boolean) => {
      calls.push(['set', enabled])
      if (failSave) throw new Error('nope')

      return { enabled, supported }
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (...args: unknown[]) => {
      calls.push(['toast', ...args])
    },
  },
}))

const { TerminalLinksSetting } = await import('./TerminalLinksSetting')

/** Run with: cd apps/desktop && bun test src/mexerica/terminal-links/TerminalLinksSetting.test.tsx */
async function render() {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(TerminalLinksSetting)))
  await act(() => Promise.resolve())

  return {
    container,
    unmount: () => act(() => root.unmount()),
  }
}

test('shows the switch and saves changes', async () => {
  calls.length = 0
  failSave = false
  supported = true
  const { container, unmount } = await render()

  try {
    const toggle = container.querySelector('[role="switch"]') as unknown as HTMLButtonElement

    assert.ok(toggle)
    assert.equal(toggle.getAttribute('aria-label'), 'Open terminal links in the conversation')
    assert.equal(toggle.getAttribute('aria-checked'), 'true')
    assert.ok(container.textContent?.includes('starting with the next terminal you open.'))
    await act(async () => toggle.click())
    assert.deepEqual(calls, [['set', false]])
    assert.equal(
      (container.querySelector('[role="switch"]') as unknown as HTMLButtonElement).getAttribute(
        'aria-checked',
      ),
      'false',
    )
  } finally {
    await unmount()
  }
})

test('renders nothing when unsupported', async () => {
  calls.length = 0
  failSave = false
  supported = false
  const { container, unmount } = await render()

  try {
    assert.equal(container.querySelector('[role="switch"]'), null)
    assert.equal(container.textContent, '')
  } finally {
    await unmount()
    supported = true
  }
})

test('reports a failed save through the toast', async () => {
  calls.length = 0
  failSave = true
  supported = true
  const { container, unmount } = await render()

  try {
    const toggle = container.querySelector('[role="switch"]') as unknown as HTMLButtonElement

    await act(async () => toggle.click())
    assert.deepEqual(calls[0], ['set', false])
    assert.equal(calls[1]?.[0], 'toast')
    assert.equal(calls[1]?.[1], 'Could not save the terminal link setting')
    assert.equal((calls[1]?.[2] as Error).message, 'nope')
  } finally {
    await unmount()
  }
})
