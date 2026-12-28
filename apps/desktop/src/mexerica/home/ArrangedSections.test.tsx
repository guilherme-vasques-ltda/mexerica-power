import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ArrangedSections, SIDEBAR_SECTION_DRAG_TYPE } = await import('./ArrangedSections')
const { useSectionHandle, useSectionPlace } = await import('./sectionArranging')
const { CAPY_BLOCK, MINE_BLOCK } = await import('./sidebarSectionOrder')

const orders: string[][] = []

beforeEach(() => {
  orders.length = 0
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
})

function Block({ name }: { name: string }) {
  const place = useSectionPlace()

  return createElement(
    'div',
    { ...useSectionHandle(), 'data-title': name },
    createElement('button', { onClick: () => place?.move(-1) }, `up ${name}`),
  )
}

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        CurrentUserContext.Provider,
        { value: { id: 'user' } as never },
        createElement(ArrangedSections, {
          teamId: 't1',
          sessionIds: ['s1', 's2'],
          onSessionOrder: (ids: string[]) => orders.push(ids),
          blocks: [CAPY_BLOCK, 's1', 's2', MINE_BLOCK].map((id) => ({
            id,
            label: id,
            node: createElement(Block, { name: id }),
          })),
        }),
      ),
    ),
  )

  return { container, unmount: () => act(() => root.unmount()) }
}

const shown = (scope: Element) =>
  [...scope.querySelectorAll('[data-section-block]')].map((node) =>
    node.getAttribute('data-section-block'),
  )
const up = (scope: Element, name: string) =>
  act(async () =>
    [...scope.querySelectorAll('button')]
      .find((node) => node.textContent === `up ${name}`)
      ?.click(),
  )

test('moving a section keeps its place after the list is drawn again', async () => {
  const view = await render()

  await up(view.container, MINE_BLOCK)
  assert.deepEqual(shown(view.container), [CAPY_BLOCK, 's1', MINE_BLOCK, 's2'])
  assert.deepEqual(orders, [])
  await view.unmount()
  const again = await render()

  assert.deepEqual(shown(again.container), [CAPY_BLOCK, 's1', MINE_BLOCK, 's2'])
  await again.unmount()
})

test('moving a Session past another sends the new Session order', async () => {
  const view = await render()

  await up(view.container, 's2')
  assert.deepEqual(orders, [['s2', 's1']])
  await view.unmount()
})

test('a title row dragged below the others moves its section there', async () => {
  const view = await render()
  const data = new Map<string, string>()
  const fire = (target: Element, type: string) =>
    act(async () => {
      const event = new dom.Event(type, { bubbles: true, cancelable: true })

      Object.assign(event, {
        clientY: 100,
        dataTransfer: {
          get types() {
            return [...data.keys()]
          },
          setData: (key: string, value: string) => data.set(key, value),
        },
      })
      target.dispatchEvent(event as never)
    })
  const title = view.container.querySelector(`[data-title="${CAPY_BLOCK}"]`)!

  await fire(title as never, 'dragstart')
  assert.equal(data.get(SIDEBAR_SECTION_DRAG_TYPE), CAPY_BLOCK)
  await fire(title as never, 'dragover')
  await fire(title as never, 'drop')
  assert.deepEqual(shown(view.container), ['s1', 's2', MINE_BLOCK, CAPY_BLOCK])
  await view.unmount()
})
