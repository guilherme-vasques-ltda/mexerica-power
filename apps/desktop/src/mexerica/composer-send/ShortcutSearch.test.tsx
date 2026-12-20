import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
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

const { ShortcutsHelpModal } = await import('../../components/ShortcutsHelpModal')
const { setComposerSendKeyMode } = await import('./preference')
const { createRoot } = await import('react-dom/client')

const doc = dom.document as unknown as Document
const ignore = () => false
const sheet = (open: boolean, onClose: () => unknown = ignore) =>
  createElement(ShortcutsHelpModal, { open, onClose })
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(async () => {
  doc.body.innerHTML = ''
  dom.localStorage.clear()
  await act(() => setComposerSendKeyMode('enter-to-send'))
})

async function openSheet(onClose: () => unknown = ignore) {
  const container = doc.createElement('div')

  doc.body.append(container)
  const root = createRoot(container)

  await act(() => root.render(sheet(true, onClose)))
  await act(() => wait(0))

  return root
}

const field = () => doc.querySelector('input[type="search"]') as HTMLInputElement
const rows = () => [...doc.querySelectorAll('li')].map((li) => li.textContent ?? '')
const labels = () =>
  [...doc.querySelectorAll('li')].map((li) => li.querySelector('span')?.textContent ?? '')

async function type(text: string) {
  const input = field()
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  setValue?.call(input, text)
  await act(() => {
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function press(key: string) {
  await act(() => {
    field().dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
      }) as unknown as Event,
    )
  })
}

test('the search field has its own name, takes focus and lists every shortcut when empty', async () => {
  const root = await openSheet()
  const all = rows().length

  assert.equal(field().getAttribute('aria-label'), 'Search shortcuts')
  assert.equal(field().getAttribute('placeholder'), 'Search by action or key')
  assert.equal(doc.activeElement, field())
  assert.ok(all > 20)
  await type('   ')
  assert.equal(rows().length, all)
  await act(() => root.unmount())
})

test('a search by action or by key, in any case, keeps only matching rows', async () => {
  const root = await openSheet()

  await type('keyboard shortcuts')
  assert.deepEqual(labels(), ['Keyboard shortcuts'])
  await type('ctrl+/')
  assert.ok(labels().includes('Keyboard shortcuts'))
  await type('NEW WINDOW')
  assert.deepEqual(labels(), ['New window'])
  await act(() => wait(450))
  assert.equal(doc.querySelector('[role="status"]')?.textContent, '1 shortcut')
  await act(() => root.unmount())
})

test('no match says so, announces it and clears back to the full list with focus kept', async () => {
  const root = await openSheet()
  const all = rows().length

  await type('xyzw')
  assert.equal(rows().length, 0)
  assert.ok(doc.body.textContent?.includes('No shortcuts match this search.'))
  await act(() => wait(450))
  assert.equal(doc.querySelector('[role="status"]')?.textContent, 'No shortcuts match this search.')
  const clear = [...doc.querySelectorAll('button')].find(
    (button) => button.textContent === 'Clear search',
  ) as HTMLButtonElement

  await act(() => clear.click())
  assert.equal(field().value, '')
  assert.equal(rows().length, all)
  assert.equal(doc.activeElement, field())
  await act(() => root.unmount())
})

test('Escape clears the search first and closes the sheet only when the field is empty', async () => {
  let closed = 0
  const root = await openSheet(() => closed++)

  await type('tab')
  await press('Escape')
  assert.equal(field().value, '')
  assert.equal(closed, 0)
  await press('Escape')
  assert.equal(closed, 1)
  await act(() => root.unmount())
})

test('with Enter for new lines, Send now is found by queue and shows it lives in the send menu', async () => {
  await act(() => setComposerSendKeyMode('enter-for-newline'))
  const root = await openSheet()

  await type('queue')
  const sendNow = rows().find((row) => row.startsWith('Send now'))

  assert.ok(sendNow?.includes('In the send menu'))
  assert.ok(rows().some((row) => row.startsWith('Send message / Approve')))
  await act(() => root.unmount())
})

test('with the default Enter, Send now keeps its keys and no menu note', async () => {
  const root = await openSheet()

  await type('send now')
  const sendNow = rows().find((row) => row.includes('Send now'))

  assert.ok(sendNow)
  assert.ok(!sendNow.includes('In the send menu'))
  await act(() => root.unmount())
})

test('reopening the sheet starts with an empty search', async () => {
  const container = doc.createElement('div')

  doc.body.append(container)
  const root = createRoot(container)

  await act(() => root.render(sheet(true)))
  await type('tab')
  await act(() => root.render(sheet(false)))
  await act(() => wait(400))
  await act(() => root.render(sheet(true)))
  await act(() => wait(0))
  assert.equal(field().value, '')
  await act(() => root.unmount())
})
