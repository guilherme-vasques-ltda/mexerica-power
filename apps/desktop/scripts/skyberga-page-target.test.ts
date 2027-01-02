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
    value(this: Element, opts?: { opacityProperty?: boolean }) {
      return (
        !this.matches('[type=hidden]') &&
        (!opts?.opacityProperty || !this.matches('[style*="opacity"]'))
      )
    },
  })
  Object.defineProperty(doc, 'elementFromPoint', { value: () => hit })

  const shadows = new WeakMap<Element, ShadowRoot>()
  const dom = { openOrClosedShadowRoot: (element: Element) => shadows.get(element) ?? null }
  const read = () => readPageTarget(doc, () => false, dom)!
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

  for (const [html, update] of [
    [
      '<input id="primary" type="submit" value="Salvar">',
      (node: HTMLInputElement) => {
        node.value = 'Pagar agora'
      },
    ],
    [
      '<form id="form" action="/antes"><input name="action" aria-label="Descrição"><button id="primary">Salvar</button></form>',
      () => doc.querySelector('#form')!.setAttribute('action', '/outro'),
    ],
    [
      '<form id="form" action="/antes"></form><button id="primary" form="form">Salvar</button>',
      () => doc.querySelector('#form')!.setAttribute('action', '/outro'),
    ],
    [
      '<button id="primary">Salvar</button><iframe></iframe>',
      () => doc.body.append(doc.createElement('iframe')),
    ],
  ] as const) {
    doc.body.innerHTML = html
    const primary = doc.querySelector<HTMLInputElement>('#primary')!
    let effects = 0

    hit = primary
    primary.addEventListener('click', () => effects++)
    const old = read()
    const ref = old.controls.find((one) => one.name === 'Salvar')!.ref

    update(primary)
    assert.equal(old.attempt(ref, click, current), 'stale')
    assert.equal(effects, 0)
  }

  doc.body.innerHTML = '<label>Descrição<input value="Rascunho"></label>'
  const field = doc.querySelector('input')!
  const written = read()

  hit = field
  field.value = 'Anotação da pessoa'
  assert.equal(
    written.attempt(written.controls[0]!.ref, { kind: 'type', value: 'Texto do pedido' }, current),
    'stale',
  )
  assert.equal(field.value, 'Anotação da pessoa')

  doc.body.innerHTML = '<input autocomplete="one-time-code" style="opacity:0">'
  assert.equal(
    readPageTarget(doc, () => false, dom),
    null,
  )

  doc.body.innerHTML = '<form><input type="hidden"><button>Enviar</button></form>'
  const omitted = read()

  assert.deepEqual(omitted.controls, [])
  assert.equal(omitted.cut, true)

  doc.body.innerHTML = '<div id="host"></div><button>Enviar</button>'
  const host = doc.querySelector('#host')!
  const root = host.attachShadow({ mode: 'closed' })

  shadows.set(host, root)
  assert.equal(read().cut, true)
  root.innerHTML = '<input type="password">'
  assert.equal(
    readPageTarget(doc, () => false, dom),
    null,
  )
})
