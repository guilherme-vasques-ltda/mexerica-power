import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { GoogleEventForm } from './googleEventForm'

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
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
mock.module('./WhereToCreate', () => ({ WhereToCreate: () => null }))

const { createRoot } = await import('react-dom/client')
const { GoogleEventEditor } = await import('./GoogleEventEditor')

const initial: GoogleEventForm = {
  title: 'Revisão amanhã das 14h às 15h',
  allDay: false,
  startDate: '2030-05-02',
  startTime: '09:00',
  endDate: '2030-05-02',
  endTime: '10:00',
  location: 'Sala 2',
  description: '',
  guests: ['ana@example.com'],
}

async function open(form = initial) {
  const mount = document.createElement('div')
  const saves: unknown[] = []

  document.body.append(mount)
  const root = createRoot(mount)

  await act(async () =>
    root.render(
      createElement(GoogleEventEditor, {
        initial: form,
        accounts: [{ id: 'a', name: 'Ana' }],
        teamId: 't',
        busy: false,
        onSave: (_ref, input) => saves.push(input),
        onCancel: () => {},
      }),
    ),
  )
  const values = () => [...mount.querySelectorAll('input')].map((input) => input.value)
  const press = (label: string) =>
    act(async () =>
      [...mount.querySelectorAll('button')].find((b) => b.textContent === label)?.click(),
    )

  return { mount, saves, values, press, close: () => act(async () => root.unmount()) }
}

test('the suggestion waits to be applied, fills only the title and the time, and saves nothing', async () => {
  const editor = await open()

  assert.match(editor.mount.querySelector('[role="status"]')?.textContent ?? '', /14:00–15:00/u)
  assert.ok(editor.values().includes('09:00'))
  await editor.press('Aplicar')
  assert.ok(editor.values().includes('Revisão'))
  assert.ok(editor.values().includes('14:00') && editor.values().includes('15:00'))
  assert.ok(!editor.values().includes('2030-05-02'))
  assert.ok(editor.values().includes('Sala 2'))
  assert.match(editor.mount.textContent ?? '', /ana@example\.com/u)
  assert.equal(editor.mount.querySelector('[role="status"]'), null)
  assert.equal(editor.saves.length, 0)
  await editor.close()
})

test('Enter in the title applies the suggestion instead of saving the sentence', async () => {
  const editor = await open()
  const title = editor.mount.querySelector('input')
  const enter = () => {
    const event = new dom.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    })

    title?.dispatchEvent(event as unknown as Event)

    return event.defaultPrevented
  }
  let taken = false

  await act(async () => {
    taken = enter()
  })
  assert.equal(taken, true)
  assert.equal(title?.value, 'Revisão')
  await act(async () => {
    taken = enter()
  })
  assert.equal(taken, false)
  assert.equal(editor.saves.length, 0)
  await editor.close()
})

test('dismissing keeps the words and the hours the person chose', async () => {
  const editor = await open()

  await editor.press('Dispensar')
  assert.ok(editor.values().includes(initial.title))
  assert.ok(editor.values().includes('09:00'))
  assert.equal(editor.mount.querySelector('[role="status"]'), null)
  await editor.close()
})
