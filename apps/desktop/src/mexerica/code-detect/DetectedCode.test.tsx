import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { MessageResponse } = await import('../../components/agent/MessageResponse')
const { setActivityFindQuery } = await import('../activity-detail/find')
const { createTextCollector } = await import('./findText')
const { setDetectCodeEnabled, useCodeFences } = await import('./preference')

const rows = Array.from({ length: 12 }, (_, id) => ({ id, nome: `peça <b>${String(id)}</b>` }))
const long = `/editar ${JSON.stringify({ cena: 'assinatura', rows })}, e agora?`

function Message({ text }: { text: string }) {
  return createElement(MessageResponse, null, useCodeFences()(text))
}

let unmount = () => {}

async function show(text: string) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(createElement(Message, { text }))
    // The highlighted body loads on its own.
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }

  return container
}

function searched(container: HTMLElement) {
  const found = createTextCollector()
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)

  for (let node = walker.nextNode(); node; node = walker.nextNode()) found.add(node as Text)

  return found
}

afterEach(() => {
  act(() => setActivityFindQuery(''))
  unmount()
  setDetectCodeEnabled(true)
})

test('a long block starts folded and opens whole, beside the words around it', async () => {
  const container = await show(long)
  const button = [...container.querySelectorAll('button')].find(
    (item) => item.textContent === 'Show all',
  )

  assert.ok(button)
  assert.match(container.querySelector('p')?.textContent ?? '', /^\/editar$/)
  assert.ok(!container.textContent?.includes('peça <b>11</b>'))
  await act(async () => button.click())
  assert.ok(container.textContent?.includes('peça <b>11</b>'))
  assert.equal(container.querySelector('b'), null)
  assert.equal(button.textContent, 'Show less')
})

test('the find bar reads the message as it was sent', async () => {
  const container = await show(long)

  await act(async () => {
    setActivityFindQuery('assinatura')
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  const { text, pieces } = searched(container)

  assert.equal(text().trim(), long)
  for (const { node, from, length, start } of pieces)
    assert.equal(node.data.slice(from, from + length), text().slice(start, start + length))
})

test('a query on one line gets a line for each clause', async () => {
  const container = await show("select * from pedidos where nome = 'a from b' limit 5;")

  assert.deepEqual(
    [...container.querySelectorAll('code > span')].map((line) => line.textContent),
    ['select *', 'from pedidos', "where nome = 'a from b'", 'limit 5;'],
  )
})

test('a line that wraps goes on under its own indentation', async () => {
  const container = await show('{"a":{"b":1}}')

  assert.deepEqual(
    [...container.querySelectorAll<HTMLElement>('code > span')].map(
      (line) => line.style.paddingInlineStart,
    ),
    ['0ch', '2ch', '4ch', '2ch', '0ch'],
  )
})

test('a short block has no fold, and the switch brings the plain text back', async () => {
  const short = 'Veja {"a":1,"b":2} aqui'
  let container = await show(short)

  assert.ok(container.querySelector('[data-detected-code] code'))
  assert.ok(!container.textContent?.includes('Show all'))
  unmount()
  setDetectCodeEnabled(false)
  container = await show(short)
  assert.equal(container.querySelector('[data-detected-code]'), null)
  assert.equal(container.textContent, short)
})
