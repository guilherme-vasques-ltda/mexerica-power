import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { TurnInterruptedPartView } from '../../components/agent/panel/TurnInterruptedPartView'
import { normalizeTurnInterruptedPart } from '../../components/agent/panel/turnInterrupted'

import { continueReply, ContinueReplyContext } from './continueReply'

import type { Message } from '../../components/agent/panel/model'

const part = normalizeTurnInterruptedPart({
  type: 'turn-interrupted',
  id: 's1:reply-cut',
  reason: 'error',
  message: 'A resposta foi cortada.',
  createdAt: '2026-12-22T08:00:00Z',
  code: 'reply_cut',
  continueWith: 'Continue de onde parou.',
})!
const reply = {
  id: 'a',
  role: 'assistant',
  parts: [{ type: 'text', text: 'Half' }, part],
} as Message
const asked = { id: 'u', role: 'user', parts: [{ type: 'text', text: 'Go' }] } as Message
const tab = { messages: [asked, reply], readOnly: false, streaming: false }

test('Continue is offered on the latest cut reply only, to whoever may write', () => {
  const offered = (over: object) => continueReply({ ...tab, ...over }, () => undefined)

  assert.equal(offered({})?.partId, part.id)
  assert.equal(offered({ messages: [asked, reply, asked] }), null)
  assert.equal(offered({ readOnly: true }), null)
  assert.equal(offered({ streaming: true }), null)
  const other = { ...reply, parts: [{ ...part, code: undefined }] } as Message

  assert.equal(offered({ messages: [asked, other] }), null)
  assert.equal(
    continueReply(null, () => undefined),
    null,
  )
})

test('the line says the reply was cut, not that the turn failed, and two clicks send once', async () => {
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
  const sent: string[] = []
  const render = (value: ReturnType<typeof continueReply>) =>
    act(() =>
      root.render(
        createElement(
          ContinueReplyContext.Provider,
          { value },
          createElement(TurnInterruptedPartView, { part }),
        ),
      ),
    )
  const click = () =>
    container
      .querySelector('button')!
      .dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as never)

  let refused = true

  await render(
    continueReply(tab, (text) => {
      const accepted = !refused

      refused = false
      if (accepted) sent.push(text)

      return accepted
    }),
  )
  assert.equal(container.textContent, 'A resposta foi cortada.Continue')
  await act(async () => {
    click()
    assert.deepEqual(sent, [], 'a refused send leaves the button ready')
    click()
    click()
  })
  assert.deepEqual(sent, ['Continue de onde parou.'])
  await render(null)
  assert.equal(container.textContent, 'A resposta foi cortada.')
  await act(() => root.unmount())
})
