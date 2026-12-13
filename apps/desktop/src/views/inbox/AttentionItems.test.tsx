import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaAttentionItem } from '../../mexerica/berga/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { AttentionItems } = await import('./AttentionItems')
const { createRoot } = await import('react-dom/client')

const failed: BergaAttentionItem = {
  key: 'step:r1:0',
  kind: 'task_failed',
  title: 'Conferir contrato',
  reasonCode: 'stalled_after_retry',
  sessionId: 'task-1',
  at: 'x',
}
const paused: BergaAttentionItem = {
  key: 'routine:t1:2',
  kind: 'routine_paused',
  title: 'Resumo diário',
  detail: 'The connection it uses was removed.',
  sessionId: 'bot-chat',
  at: 'x',
}

test('a failed Task and a paused automation wait in the Inbox, each with the button to its case', async () => {
  const opened: string[] = []
  const dismissed: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as Element)

  await act(async () =>
    root.render(
      createElement(AttentionItems, {
        items: [
          failed,
          paused,
          { ...paused, key: 'routine:t2:1', title: 'Sem conversa', sessionId: undefined },
        ],
        onOpen: (sessionId: string) => opened.push(sessionId),
        onDismiss: (item: BergaAttentionItem) => dismissed.push(item.key),
      }),
    ),
  )
  const text = container.textContent ?? ''

  assert.match(text, /Task failed: Conferir contrato/)
  assert.match(text, /The step stopped twice without a result, even after one automatic retry\./)
  assert.match(text, /Automation paused: Resumo diário/)
  assert.match(text, /The connection it uses was removed\./)
  const buttons = [...container.querySelectorAll('button')]
  const label = (name: string) => buttons.filter((node) => node.textContent === name)

  assert.equal(label('Open task').length, 1)
  assert.equal(label('Open automation').length, 1, 'no button for a case with no conversation')
  assert.equal(label('Dismiss').length, 3)
  await act(async () => label('Open task')[0].click())
  await act(async () => label('Open automation')[0].click())
  await act(async () => label('Dismiss')[1].click())
  assert.deepEqual(opened, ['task-1', 'bot-chat'])
  assert.deepEqual(dismissed, ['routine:t1:2'])
  await act(async () =>
    root.render(createElement(AttentionItems, { items: [], onOpen() {}, onDismiss() {} })),
  )
  assert.equal(container.textContent, '')
  await act(async () => root.unmount())
})
