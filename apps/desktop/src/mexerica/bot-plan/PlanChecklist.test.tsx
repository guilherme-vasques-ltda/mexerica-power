import assert from 'node:assert/strict'

import { afterEach, describe, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { PlanItem } from './plan'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { PlanStrip } = await import('./PlanStrip')
const { PlannedLine } = await import('./PlannedLine')

const roots: { unmount: () => void }[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
  document.body.innerHTML = ''
})

const items: PlanItem[] = [
  { text: 'Ler o contrato', status: 'completed' },
  { text: 'Conferir os valores', status: 'in_progress' },
  { text: 'Escrever o resumo', status: 'pending' },
  { text: 'Pedir o envio', status: 'dropped' },
]

async function mount(node: ReturnType<typeof createElement>) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  roots.push(root)

  await act(async () => root.render(node))

  return { container, root }
}

const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLElement

const stripButton = () =>
  document.querySelector<HTMLElement>('[data-composer-overlay] button') as HTMLElement

const popup = () => document.querySelector('[aria-label="Checklist"]')

describe('PlanStrip', () => {
  test('says where the bot is and what is next, with a button for the list', async () => {
    const { container } = await mount(createElement(PlanStrip, { items }))

    assert.match(container.textContent ?? '', /Step 2 of 3 · Next: Escrever o resumo/)
    assert.ok(button('View checklist'))
    assert.equal(popup(), null)
    assert.equal(container.querySelector('[data-composer-overlay]') !== null, true)
  })

  test("shows only the bot's own words, never a raw payload", async () => {
    const { container } = await mount(createElement(PlanStrip, { items }))
    const text = container.textContent ?? ''

    assert.doesNotMatch(text, /[{}]|todos|status/)
  })

  test('renders nothing when every step was dropped', async () => {
    const { container } = await mount(
      createElement(PlanStrip, { items: [{ text: 'A', status: 'dropped' }] }),
    )

    assert.equal(container.innerHTML, '')
  })

  test('opens the whole list with a word for each state and closes on Esc back to the button', async () => {
    await mount(createElement(PlanStrip, { items }))
    const trigger = button('View checklist')

    await act(async () => {
      trigger.focus()
      trigger.click()
    })
    const list = popup()

    assert.ok(list)
    const rows = [...list.querySelectorAll('li')].map((li) => li.textContent)

    assert.deepEqual(rows, [
      'Ler o contratoDone',
      'Conferir os valoresIn progress',
      'Escrever o resumoTo do',
      'Pedir o envioSkipped',
    ])
    assert.match(list.textContent ?? '', /1 of 3 steps done/)

    await act(async () => {
      document.activeElement?.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    assert.equal(popup(), null)
    assert.equal(document.activeElement, trigger)
  })
})

describe('PlannedLine', () => {
  test('sums up the plan under the answer and opens the same list', async () => {
    const { container } = await mount(createElement(PlannedLine, { items }))

    assert.match(container.textContent ?? '', /1 of 3 steps done/)
    await act(async () => button('View checklist').click())
    assert.equal(popup()?.querySelectorAll('li').length, 4)
  })

  test('says planned, or done, and has a form for one step', async () => {
    const planned = await mount(
      createElement(PlannedLine, { items: [{ text: 'A', status: 'pending' }] }),
    )

    assert.match(planned.container.textContent ?? '', /^1 step planned/)
    const done = await mount(
      createElement(PlannedLine, {
        items: [
          { text: 'A', status: 'completed' },
          { text: 'B', status: 'completed' },
        ],
      }),
    )

    assert.match(done.container.textContent ?? '', /^2 steps done/)
  })
})

describe('a turn that ends with the checklist open', () => {
  const turn = (ended: boolean) =>
    createElement(
      'div',
      null,
      createElement(PlannedLine, { items: [{ text: 'Antigo', status: 'completed' }] }),
      ended
        ? createElement(PlannedLine, { items: items.map((i) => ({ ...i, status: 'completed' })) })
        : createElement(PlanStrip, { items }),
    )

  test('hands the focus to the line under the answer instead of dropping it', async () => {
    const { root } = await mount(turn(false))

    await act(async () => {
      stripButton().focus()
      stripButton().click()
    })
    assert.ok(popup())

    await act(async () => root.render(turn(true)))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

    assert.equal(popup(), null)
    const lines = [...document.querySelectorAll('[data-planned-line] button')]

    assert.equal(lines.length, 2)
    assert.equal(document.activeElement, lines[1])
  })

  test('does not take the focus from where it already went', async () => {
    const { root } = await mount(turn(false))
    const composer = document.createElement('textarea')

    document.body.append(composer)
    await act(async () => {
      stripButton().click()
    })
    await act(async () => {
      root.render(turn(true))
      composer.focus()
    })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

    assert.equal(document.activeElement, composer)
  })

  test('leaves the focus alone when the list was never opened', async () => {
    const { root } = await mount(turn(false))
    const other = document.createElement('input')

    document.body.append(other)
    other.focus()
    await act(async () => root.render(turn(true)))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

    assert.equal(document.activeElement, other)
  })
})
