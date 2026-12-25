import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'

import type { ToolPart } from './parts'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { ToolRunView } = await import('./ToolRunView')

let mounts = 0

function Call() {
  useEffect(() => {
    mounts += 1
  }, [])

  return <button data-call="">Details</button>
}

const call = (toolCallId: string): ToolPart => ({
  type: 'tool',
  toolCallId,
  toolName: 'bash',
  state: 'output-available',
  input: { command: 'echo hi' },
  output: 'hi',
})

test('folding a run of calls takes them out of reach without mounting them again', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () =>
    root.render(
      <ToolRunView
        parts={[call('c1'), call('c2')]}
        now={0}
        items={[
          { index: 0, node: <Call /> },
          { index: 1, node: <Call /> },
        ]}
      />,
    ),
  )
  const toggle = host.querySelector<HTMLButtonElement>('[data-chat-fold-toggle]')!
  const reachable = () => !host.querySelector('[data-call]')!.closest('[inert], [aria-hidden=true]')
  const states: [string | null, boolean, number][] = []
  const note = () => states.push([toggle.getAttribute('aria-expanded'), reachable(), mounts])

  note()
  await act(async () => toggle.click())
  note()
  await act(async () => toggle.click())
  note()
  assert.deepEqual(states, [
    ['false', false, 2],
    ['true', true, 2],
    ['false', false, 2],
  ])
  await act(async () => root.unmount())
})
