import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis) && !(key in globals)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { ComposerSendControls } = await import('../../components/agent/panel/composerControls')

async function open() {
  const host = dom.document.createElement('div')
  const calls: string[] = []

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const render = (running: boolean) =>
    act(() =>
      root.render(
        createElement(ComposerSendControls, {
          hero: false,
          readOnly: false,
          runtimeCanCancel: running,
          hasQueueablePayload: false,
          sendDisabled: false,
          onSubmit: () => calls.push('send'),
          onStop: () => calls.push('stop'),
        }),
      ),
    )
  const fire = (label: string, event: InstanceType<typeof dom.Event>) =>
    act(async () => {
      host.querySelector(`[aria-label=${label}]`)?.dispatchEvent(event)
    })

  await render(false)

  return {
    calls,
    starts: () => render(true),
    click: (label: string, detail = 1) =>
      fire(label, new dom.MouseEvent('click', { bubbles: true, detail })),
    leave: (label: string) => fire(label, new dom.MouseEvent('pointerout', { bubbles: true })),
  }
}

test('the second half of a double click on Send does not stop the request', async () => {
  const { calls, starts, click } = await open()

  await click('Send')
  await starts()
  await click('Stop', 2)
  assert.deepEqual(calls, ['send'])
})

test('Stop works at once after the pointer left it', async () => {
  const { calls, starts, click, leave } = await open()

  await click('Send')
  await starts()
  await leave('Stop')
  await click('Stop')
  assert.deepEqual(calls, ['send', 'stop'])
})

test('a key press on Stop, and a Stop nobody just sent from, are never held', async () => {
  const pressed = await open()

  await pressed.click('Send')
  await pressed.starts()
  await pressed.click('Stop', 0)
  assert.deepEqual(pressed.calls, ['send', 'stop'])

  const opened = await open()

  await opened.starts()
  await opened.click('Stop')
  assert.deepEqual(opened.calls, ['stop'])
})

test('the guard ends by itself', async () => {
  const { calls, starts, click } = await open()
  const now = Date.now

  await click('Send')
  await starts()
  try {
    Date.now = () => now() + 3000
    await click('Stop')
  } finally {
    Date.now = now
  }
  assert.deepEqual(calls, ['send', 'stop'])
})
