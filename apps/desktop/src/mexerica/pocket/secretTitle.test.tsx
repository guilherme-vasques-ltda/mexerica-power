import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { SecretCard } from '../../components/agent/panel/SecretCard'

import { PocketCode } from './PocketCode'
import { secretTitle } from './secretTitle'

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

test('a well-known key is asked for by the name of its service', () => {
  assert.equal(secretTitle('FAL_KEY', 'Nina'), 'Nina needs your fal.ai key')
  assert.equal(secretTitle('github_token', 'Nina'), 'Nina needs your GitHub key')
  assert.equal(secretTitle('OPENAI_API_KEY'), 'Your OpenAI key is needed')
})

test('any other key is asked for by its own name, however close to a known one', () => {
  for (const key of [
    'FAL_KEY_2',
    'MY_FAL_KEY',
    'OPENAI',
    'constructor',
    'AWS_SECRET_ACCESS_KEY',
    'CLOUDFLARE_API_TOKEN',
  ])
    assert.equal(secretTitle(key, 'Nina'), `Nina needs a key or password: ${key}`)
})

test('the Bot cannot name the service, and the technical name stays in the details', async () => {
  const card = async (name: string, reason: string) => {
    const { box, close } = await drawn(
      <CardConversationContext.Provider value={{ teamId: 't', sessionId: 'bot', name: 'Nina' }}>
        <SecretCard toolCallId="s" name={name} reason={reason} state="open" />
      </CardConversationContext.Provider>,
    )
    const id = box.querySelector('[role="group"]')?.getAttribute('aria-labelledby') ?? ''
    const title = box.querySelector(`[id="${id}"]`)?.textContent
    const more = box.querySelector('button[aria-expanded]') as unknown as HTMLButtonElement | null

    await act(() => more?.click())
    const text = box.textContent ?? ''

    await close()

    return { title, text }
  }
  const unknown = await card('BANK_PIN', 'Nina needs your fal.ai key')

  assert.equal(unknown.title, 'Nina needs a key or password: BANK_PIN')
  assert.doesNotMatch(unknown.text, /Technical name/)
  const known = await card('FAL_KEY', 'Your bank asked for it')

  assert.equal(known.title, 'Nina needs your fal.ai key')
  assert.match(known.text, /Technical name.*FAL_KEY/s)
})

test('the folder of a request has a plain name, and its value stays whole', async () => {
  const folder = `/srv/${'shop/'.repeat(40)}`
  const { box, close } = await drawn(<PocketCode label="Data" value={{ cwd: folder, days: 3 }} />)
  const names = () => [...box.querySelectorAll('dt')].map((name) => name.textContent)

  assert.deepEqual(names(), ['Folder', 'days'])
  assert.equal(box.querySelector('dd')?.textContent, folder)
  await close()
  // An input that has a field of that name keeps the two apart.
  const both = await drawn(<PocketCode label="Data" value={{ cwd: '/a', Folder: '/b' }} />)

  assert.deepEqual(
    [...both.box.querySelectorAll('dt')].map((name) => name.textContent),
    ['cwd', 'Folder'],
  )
  await both.close()
})
