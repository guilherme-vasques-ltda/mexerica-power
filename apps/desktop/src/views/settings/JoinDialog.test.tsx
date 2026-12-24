// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

// Run with: cd apps/desktop && bun test src/views/settings/JoinDialog.test.tsx

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const connect = mock(async () => {})
let phase: 'idle' | 'online' = 'idle'

mock.module('../../components/ui/toast', () => ({ toast: { success: mock() } }))
mock.module('../../components/Modal', () => ({
  Modal: (props: { title: string; children: ReactNode; footer: ReactNode }) =>
    createElement(
      'div',
      { role: 'dialog', 'aria-label': props.title },
      props.children,
      props.footer,
    ),
}))
mock.module('./SshHostField', () => ({
  SshHostField: (props: { onChange: (value: string) => void }) =>
    createElement('button', { type: 'button', onClick: () => props.onChange('me@box') }, 'host'),
}))
mock.module('./useSshJoin', () => ({
  useSshJoin: () => ({ phase, output: '', computer: null, connect }),
}))

const { createRoot } = await import('react-dom/client')
const { JoinDialog } = await import('./JoinDialog')

const OFFICIAL = 'https://download.mexerica.app/cli/install.sh'

async function open(cliInstallUrl: string | undefined, run: (container: HTMLElement) => unknown) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  connect.mockClear()
  await act(async () =>
    root.render(
      createElement(JoinDialog, {
        join: {
          token: 'fixture',
          expiresAt: '',
          apiUrl: 'https://api.example.test',
          cliInstallUrl,
        },
        onClose: () => {},
      }),
    ),
  )
  try {
    await run(container)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

const press = async (container: HTMLElement, label: string) => {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label)

  assert.ok(button, label)
  await act(async () => button.click())
}

test('with the published installer both ways are ready at once', async () => {
  await open(OFFICIAL, async (container) => {
    assert.equal(container.querySelector('input[type="checkbox"]'), null)
    assert.match(container.textContent ?? '', /Connecting installs the Mexerica CLI there/)
    assert.ok(container.querySelector('pre')?.textContent?.includes(OFFICIAL))
    await press(container, 'host')
    await press(container, 'Connect')
    assert.deepEqual(connect.mock.calls, [['me@box']])
  })
})

for (const url of [undefined, 'https://installer.example/install.sh'])
  test(`without the published installer nothing installs (${String(url)})`, async () => {
    await open(url, async (container) => {
      assert.equal(container.querySelector('pre'), null)
      assert.match(container.textContent ?? '', /Installation by command is not yet available/)
      await press(container, 'host')
      await press(container, 'Connect')
      assert.equal(connect.mock.calls.length, 0)
      // A computer that already has the CLI still joins, and nothing is downloaded there.
      await act(async () =>
        container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click(),
      )
      assert.doesNotMatch(container.querySelector('pre')?.textContent ?? 'none', /curl|none/)
      await press(container, 'Connect')
      assert.equal(connect.mock.calls.length, 1)
    })
  })

test('once the computer is online only Done is left to press', async () => {
  phase = 'online'
  try {
    await open(OFFICIAL, (container) => {
      const labels = [...container.querySelectorAll('button')].map((b) => b.textContent)

      assert.equal(container.querySelector('pre'), null)
      assert.ok(labels.includes('Done'))
      assert.ok(!labels.includes('Copy') && !labels.includes('Close'))
    })
  } finally {
    phase = 'idle'
  }
})
