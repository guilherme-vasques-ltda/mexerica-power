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

test('search covers the grouped catalogue without making unsupported entries selectable', async () => {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const picks: string[] = []

  dom.document.body.append(node)
  try {
    await act(async () =>
      root.render(
        <CardGrid
          selected={null}
          saved={['maritaca', 'maritaca']}
          connected={['maritaca']}
          legacy={[]}
          offered
          onPick={(id) => picks.push(id)}
        />,
      ),
    )
    assert.match(node.textContent ?? '', /Connect with an API key/)
    assert.match(node.textContent ?? '', /Connect with Mexerica/)
    assert.match(node.textContent ?? '', /Sign in with an account/)
    assert.match(node.textContent ?? '', /Maritaca AI2 connections/)
    const logo = (name: string) =>
      [...node.querySelectorAll('button[role=radio]')]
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
    const radios = node.querySelectorAll('button[role=radio]')

    assert.equal(radios.length, 1)
    assert.match(radios[0].textContent ?? '', /Verboo Code API/)
    await act(async () => (radios[0] as typeof input).click())
    assert.deepEqual(picks, ['verboo'])
    await search('radius')
    assert.match(node.textContent ?? '', /Radius/)
    assert.equal(node.querySelectorAll('button[role=radio]').length, 0)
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
  const names = () =>
    [...node.querySelectorAll('button[role=radio]')].map((row) => row.textContent ?? '')
  const render = (saved: ('impossibl' | 'maritaca')[], off?: 'impossibl'[]) =>
    act(async () =>
      root.render(
        <CardGrid
          selected={null}
          saved={saved}
          connected={[]}
          legacy={[]}
          offered={false}
          off={off}
          onPick={() => undefined}
        />,
      ),
    )

  dom.document.body.append(node)
  try {
    await render([])
    const impossibl = names().find((name) => name.startsWith('Impossibl'))

    assert.match(impossibl ?? '', /Needs a key/)
    assert.match(
      [...node.querySelectorAll('button[role=radio]')]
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
