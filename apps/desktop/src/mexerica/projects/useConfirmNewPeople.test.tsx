import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
const queries = { ...(await import('./queries')) }

mock.module('./queries', () => ({ ...queries, useCapability: () => true }))

const { useConfirmNewPeople } = await import('./useConfirmNewPeople')

const saved = { visibility: 'members', memberIds: ['bia'], createdBy: 'me' } as never
let saves = 0

function Save({ visibility }: { visibility: string }) {
  const people = useConfirmNewPeople('team', saved, { visibility, memberIds: ['bia'] } as never)

  return createElement(
    Fragment,
    null,
    createElement('button', { onClick: () => people.confirm(() => saves++) }, 'Save'),
    people.dialog,
  )
}

const press = (name: string) =>
  act(async () => {
    ;[...document.querySelectorAll('button')].find((one) => one.textContent === name)!.click()
    await new Promise((done) => setTimeout(done, 20))
  })

async function open(visibility: string) {
  saves = 0
  document.body.innerHTML = ''
  const root = createRoot(document.body.appendChild(document.createElement('div')))

  await act(async () => root.render(createElement(Save, { visibility })))
}

test('opening to the whole team is confirmed before saving', async () => {
  await open('team')
  await press('Save')

  assert.equal(saves, 0)
  assert.match(
    document.body.textContent ?? '',
    /The whole team will read the whole conversation, including what was already written\./u,
  )
  await press('Open to the team')
  assert.equal(saves, 1)
})

test('a save that adds nobody goes straight through', async () => {
  await open('members')
  await press('Save')

  assert.equal(saves, 1)
})
