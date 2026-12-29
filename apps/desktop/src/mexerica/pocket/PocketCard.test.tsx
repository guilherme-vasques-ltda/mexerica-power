import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'

import { PocketCard } from './PocketCard'

import type { ReactElement } from 'react'

async function drawn(card: ReactElement) {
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
  const box = dom.document.createElement('div')

  dom.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)

  await act(() => root.render(card))

  return { box, close: () => act(() => root.unmount()) }
}

test('a box is a group named by its sentence, and its details open by a button that says so', async () => {
  const { box, close } = await drawn(
    <CardConversationContext.Provider value={{ teamId: 't', sessionId: 'bot', name: 'Nina' }}>
      <PocketCard title="Nina needs a key" details="Kept on this computer">
        <button type="button">Save</button>
      </PocketCard>
    </CardConversationContext.Provider>,
  )
  const card = box.querySelector('[role="group"]')
  const more = box.querySelector('button[aria-expanded]')
  const details = box.querySelector(`[id="${more?.getAttribute('aria-controls') ?? ''}"]`)

  assert.equal(
    box.querySelector(`[id="${card?.getAttribute('aria-labelledby') ?? ''}"]`)?.textContent,
    'Nina needs a key',
  )
  assert.equal(details?.hasAttribute('hidden'), true)
  await act(() => (more as unknown as HTMLButtonElement).click())
  assert.equal(more?.getAttribute('aria-expanded'), 'true')
  assert.equal(details?.hasAttribute('hidden'), false)
  assert.equal(more?.textContent, 'Hide details')
  await close()
})

test('outside a conversation, with nothing more to say, it is the sentence and the pocket', async () => {
  const { box, close } = await drawn(<PocketCard title="Share usage data?">Yes or no</PocketCard>)

  assert.equal(box.textContent, 'Share usage data?Yes or no')
  assert.equal(box.querySelector('button'), null)
  await close()
})
