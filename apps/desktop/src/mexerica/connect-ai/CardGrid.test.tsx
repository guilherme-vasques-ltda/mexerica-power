import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  localStorage: { getItem: () => 'en' },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
const { createRoot } = await import('react-dom/client')
const { CardGrid } = await import('./CardGrid')

test('the Add connection page groups the catalogue, and search keeps unsupported entries unselectable', async () => {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const picks: string[] = []

  dom.document.body.append(node)
  try {
    await act(async () =>
      root.render(
        <CardGrid
          saved={['maritaca', 'maritaca']}
          legacy={['fireworks']}
          offered
          onPick={(id) => picks.push(id)}
        />,
      ),
    )
    const groups = [...node.querySelectorAll('section')].map((row) =>
      row.getAttribute('aria-label'),
    )

    assert.deepEqual(groups, ['Subscriptions', 'Coding plans', 'Access keys', 'Your own address'])
    const group = (name: string) => node.querySelector(`section[aria-label="${name}"]`)

    assert.match(group('Coding plans')?.textContent ?? '', /Z\.AI Coding Plan/)
    assert.doesNotMatch(group('Access keys')?.textContent ?? '', /Coding Plan/)
    assert.match(group('Access keys')?.textContent ?? '', /Mexerica AI/)
    assert.match(node.textContent ?? '', /Maritaca AI2 connections/)
    assert.match(node.textContent ?? '', /FireworksKey already saved/)
    const cards = () =>
      [...node.querySelectorAll('button:not([role])')].filter((row) => row.querySelector('span'))
    const logo = (name: string) =>
      cards()
        .find((row) => row.textContent.includes(name))
        ?.querySelector('img')

    assert.match(logo('Fireworks')?.getAttribute('src') ?? '', /fireworks-color\.svg/)
    assert.match(logo('Ant Ling')?.getAttribute('src') ?? '', /ling-color\.svg/)
    assert.match(logo('Maritaca AI')?.getAttribute('src') ?? '', /maritaca\.svg/)
    assert.match(logo('Groq')?.getAttribute('src') ?? '', /groq\.svg/)
    const input = node.querySelector('input')
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    assert.ok(input && setValue)
    const search = (text: string) =>
      act(async () => {
        setValue.call(input, text)
        input.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })

    await search('VerBoo')
    const radios = cards().filter((row) => !row.closest('[aria-label="Subscriptions"]'))

    assert.equal(radios.length, 1)
    assert.match(radios[0].textContent ?? '', /Verboo Code API/)
    await act(async () => (radios[0] as typeof input).click())
    assert.deepEqual(picks, ['verboo'])
    await search('radius')
    assert.match(node.textContent ?? '', /Radius/)
    assert.equal(cards().length, 0)
    await search('unknown fixture')
    assert.match(node.textContent ?? '', /No matching AI providers/)
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
})

test('a card the server took out stays hidden unless it already has a saved connection', async () => {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const cards = () => [...node.querySelectorAll('section[aria-label="Access keys"] button')]
  const names = () => cards().map((row) => row.textContent ?? '')
  const render = (saved: ('impossibl' | 'maritaca')[], off?: 'impossibl'[]) =>
    act(async () =>
      root.render(
        <CardGrid saved={saved} legacy={[]} offered={false} off={off} onPick={() => undefined} />,
      ),
    )

  dom.document.body.append(node)
  try {
    await render([])
    const impossibl = names().find((name) => name.startsWith('Impossibl'))

    assert.equal(impossibl, 'Impossibl')
    assert.match(
      cards()
        .find((row) => row.textContent.startsWith('Impossibl'))
        ?.querySelector('img')
        ?.getAttribute('src') ?? '',
      /impossibl\.png/,
    )
    await render(['maritaca'], ['impossibl'])
    assert.equal(
      names().some((name) => name.startsWith('Impossibl')),
      false,
    )
    await render(['impossibl'], ['impossibl'])
    assert.match(names().find((name) => name.startsWith('Impossibl')) ?? '', /1 connection/)
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
})
