import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Tab } from '../../components/agent/panel/model'

const toasts: string[][] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (...shown: string[]) => toasts.push(shown) },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { refusedTopicSend, useRefusedSend } = await import('./refusedSend')
const { createRoot } = await import('react-dom/client')

const sent = { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'deploy it' }] }
const tab = {
  id: 'tab-a',
  sessionId: 'topic-a',
  messages: [sent],
  streaming: true,
  streamId: 'stream-1',
  error: null,
} as unknown as Tab

test('a refused send leaves the transcript and returns to its own composer once', async () => {
  const next = refusedTopicSend(
    tab,
    { id: 'm1', text: 'deploy it', filePaths: ['/a.png'] },
    { type: 'topic-send-refused', reason: 'model' },
  )

  assert.deepEqual(next.messages, [])
  assert.equal(next.streaming, false)
  assert.equal(next.streamId, null)
  assert.deepEqual(toasts, [
    [
      'The model for this topic is not available',
      'Your message was not sent and is back in the message box.',
    ],
  ])

  const inserted: unknown[] = []
  const root = createRoot(dom.document.createElement('div') as unknown as Element)
  const show = async (sessionId: string) => {
    function Probe() {
      useRefusedSend(sessionId, (text, filePaths) => inserted.push([sessionId, text, filePaths]))

      return null
    }

    await act(async () => root.render(createElement(Probe)))
  }

  // Another conversation on screen never takes it.
  await show('topic-b')
  assert.deepEqual(inserted, [])
  await show('topic-a')
  await show('topic-a')
  assert.deepEqual(inserted, [['topic-a', 'deploy it', ['/a.png']]])
  await act(async () => root.unmount())
})

test('a window that did not send it keeps the message and promises nothing', () => {
  toasts.length = 0
  const next = refusedTopicSend(tab, undefined, { type: 'topic-send-refused', reason: 'model' })

  assert.deepEqual(next.messages, [sent])
  assert.equal(next.streaming, false)
  assert.deepEqual(toasts, [
    ['The model for this topic is not available', 'Your message was not sent'],
  ])
})
