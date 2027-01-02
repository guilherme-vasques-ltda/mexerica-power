import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { MenuItemConstructorOptions } from 'electron'
import type { MenuActs, MenuNow } from './menu-bar.ts'

type Item = MenuItemConstructorOptions & { submenu?: Item[] }
const trays: FakeTray[] = []
let language = 'pt-BR'

class FakeTray {
  listeners: Record<string, () => void> = {}
  popped: Item[][] = []
  gone = false
  image: unknown
  constructor(image: unknown) {
    this.image = image
    trays.push(this)
  }
  setToolTip() {}
  setImage(image: unknown) {
    this.image = image
  }
  on(event: string, listener: () => void) {
    this.listeners[event] = listener
  }
  popUpContextMenu(items: Item[]) {
    this.popped.push(items)
  }
  destroy() {
    this.gone = true
  }
}

mock.module('electron', {
  namedExports: { Tray: FakeTray, Menu: { buildFromTemplate: (items: Item[]) => items } },
})
mock.module('../../i18n.ts', { namedExports: { activeLocaleCode: () => language } })
mock.module('./menu-bar-icon.ts', { namedExports: { menuBarIcon: (name: string) => name } })
const { createMenuBar, menuItems } = await import('./menu-bar.ts')

const did: string[] = []
const acts: MenuActs = {
  open: () => did.push('open'),
  stop: () => did.push('stop'),
  listen: (on) => did.push(`listen ${String(on)}`),
  ai: (preference) => did.push(`ai ${preference}`),
  settings: () => did.push('settings'),
  hide: () => did.push('hide'),
  quit: () => did.push('quit'),
}
const rest: MenuNow = { state: null, shortcut: 'Control+shift+space', listens: false }
const labels = (items: Item[]) => items.map(({ label, type }) => label ?? type)
const click = (items: Item[], label: string) =>
  (items.find((item) => item.label === label)?.click as (() => void) | undefined)?.()

test('at rest the menu offers only what there is, with the keys beside Open', () => {
  const items = menuItems(rest, acts) as Item[]

  assert.deepEqual(labels(items), [
    'Abrir a Skyberga',
    'separator',
    'Ouvir quando eu chamar',
    'separator',
    'Ajustes…',
    'Esconder este ícone',
    'separator',
    'Desligar a Skyberga',
  ])
  assert.equal(items[0]?.accelerator, 'Control+shift+space')
  assert.equal(items[0].registerAccelerator, false, 'the keys are heard everywhere, not here')
  for (const label of labels(items)) click(items, label!)
  assert.deepEqual(did.splice(0), ['open', 'listen true', 'settings', 'hide', 'quit'])
})

test('with a session open it says the state, stops it, and shows the AI in use', () => {
  const now: MenuNow = {
    state: 'asking',
    listens: true,
    ai: { preference: 'fast', effective: { source: 'agent', fallback: 'offline' } },
  }
  const items = menuItems(now, acts) as Item[]
  const [state, stop] = items
  const ai = items.find(({ submenu }) => submenu)!.submenu!

  assert.deepEqual([state?.label, state?.enabled], ['Preciso de você', false])
  assert.equal(stop?.label, 'Parar')
  click(items, 'Parar')
  click(items, 'Ouvir quando eu chamar')
  assert.deepEqual(
    ai.map(({ label, checked, type }) => [label ?? type, checked ?? null]),
    [
      ['Rápida', true],
      ['IA do Agente', false],
      ['separator', null],
      ['Em uso: IA do Agente', null],
    ],
  )
  click(ai, 'IA do Agente')
  assert.deepEqual(did.splice(0), ['stop', 'listen false', 'ai agent'])
})

test('the icon is there only while wanted, and the menu is made at the click', () => {
  let now: MenuNow | null = null
  const bar = createMenuBar(() => now, acts)

  bar.refresh()
  assert.equal(trays.length, 0)
  now = rest
  bar.refresh()
  bar.refresh()
  const [tray] = trays

  assert.equal(trays.length, 1)
  assert.equal(tray?.image, 'rest')
  now = { ...rest, state: 'working' }
  bar.refresh()
  assert.equal(tray?.image, 'open')
  now = { ...rest, state: 'paused' }
  language = 'en'
  tray!.listeners.click!()
  assert.equal(tray!.popped[0]?.[0]?.label, 'Paused', 'what is true at the click')
  now = null
  tray!.listeners.click!()
  assert.equal(tray!.popped.length, 1)
  bar.refresh()
  assert.equal(tray!.gone, true)
  now = rest
  bar.refresh()
  assert.equal(trays.length, 2, 'and it comes back')
})
