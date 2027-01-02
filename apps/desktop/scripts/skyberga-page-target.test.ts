import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { readPageTarget } from '../chrome-extension/mexerica/page-target.ts'

test('admitted page controls are compared again, with no success claim or repeat', (t) => {
  const window = new Window()
  const doc = window.document as unknown as Document
  const keys = [
    'HTMLElement',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'HTMLSelectElement',
    'HTMLButtonElement',
    'HTMLLabelElement',
    'InputEvent',
    'Event',
  ] as const

  for (const key of keys) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)

    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] })
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  let hit: Element | null

  Object.defineProperty(window.Element.prototype, 'checkVisibility', {
    value(this: Element) {
      return !this.matches('[type=hidden], [style*="opacity"]')
    },
  })
  Object.defineProperty(doc, 'elementFromPoint', { value: () => hit })

  const read = () => readPageTarget(doc, () => false)!
  const card = (title: string) =>
    `<ul><li id="row">${title} <button id="one">Abrir</button></li><li>Outros <button>Abrir</button></li></ul>`
  const set = () => {
    doc.body.innerHTML = card('Camisa azul')
    const button = doc.querySelector<HTMLButtonElement>('#one')!
    let pressed = 0

    hit = button
    button.addEventListener('click', () => pressed++)

    return { button, pressed: () => pressed }
  }
  const click = { kind: 'click' } as const
  const current = () => true

  const { button, pressed } = set()
  const list = read()
  const one = list.controls[0]!

  assert.equal(one.name, 'Abrir')
  assert.equal(one.beside, 'Camisa azul')
  assert.equal(list.attempt(one.ref, click, current), 'unconfirmed')
  assert.equal(list.attempt(one.ref, click, current), 'stale')
  assert.equal(pressed(), 1)
  assert.ok(button.isConnected)

  for (const changed of [
    (node: HTMLElement) => {
      node.textContent = 'Enviar'
    },
    (node: HTMLElement) => node.setAttribute('aria-label', 'Apagar'),
    (node: HTMLElement) => {
      node.parentElement!.firstChild!.textContent = 'Camisa verde '
    },
    (node: HTMLElement) => node.setAttribute('disabled', ''),
    () => {
      hit = doc.body
    },
  ]) {
    const next = set()
    const before = read()

    changed(next.button)
    assert.equal(before.attempt(before.controls[0]!.ref, click, current), 'stale')
    assert.equal(next.pressed(), 0)
  }

  for (let i = 0; i < 10; i++) {
    const next = set()
    const before = read()

    assert.equal(
      before.attempt(before.controls[0]!.ref, click, () => false),
      'stale',
    )
    assert.equal(next.pressed(), 0)
  }

  const next = set()
  const before = read()

  const password = doc.createElement('input')

  password.setAttribute('type', 'password')
  doc.body.append(password)
  assert.equal(before.attempt(before.controls[0]!.ref, click, current), 'protected')
  assert.equal(next.pressed(), 0)
  assert.equal(
    readPageTarget(doc, () => false),
    null,
  )

  doc.body.innerHTML = `
    <label id="drawn"><input id="choice" type="radio" style="opacity:0">Plano anual</label>
    <ul><li id="city" role="option">Recife</li></ul>
    <label>Estado<select id="state"><option>Bahia</option><option>Ceará</option></select></label>
    <iframe></iframe>
  `
  const options = read()

  assert.equal(options.cut, true)
  assert.deepEqual(
    options.controls.map(({ role, name }) => [role, name]),
    [
      ['radio', 'Plano anual'],
      ['option', 'Recife'],
      ['select', 'Estado'],
    ],
  )
  hit = doc.querySelector('#drawn')
  assert.equal(options.attempt(options.controls[0]!.ref, click, current), 'unconfirmed')
  assert.equal(doc.querySelector<HTMLInputElement>('#choice')!.checked, true)
  hit = doc.querySelector('#state')
  assert.equal(
    options.attempt(options.controls[2]!.ref, { kind: 'select', index: 1 }, current),
    'unconfirmed',
  )
  assert.equal(doc.querySelector<HTMLSelectElement>('#state')!.selectedIndex, 1)
})
