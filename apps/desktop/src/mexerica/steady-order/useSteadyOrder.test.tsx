import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { useSteadyOrder } = await import('./useSteadyOrder')

test('an open list keeps its order, takes new rows at the end, and sorts again once closed', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const List = ({ ids, open }: { ids: string[]; open: boolean }) =>
    createElement(
      'p',
      null,
      useSteadyOrder(
        ids.map((id) => ({ id })),
        open,
      )
        .map(({ id }) => id)
        .join(' '),
    )
  const show = async (ids: string[], open: boolean) => {
    await act(async () => root.render(createElement(List, { ids, open })))

    return host.textContent
  }

  expect(await show(['a', 'c'], false)).toBe('a c')
  expect(await show(['a', 'c'], true)).toBe('a c')
  expect(await show(['b', 'a', 'c'], true)).toBe('a c b')
  expect(await show(['b', 'c', 'a'], true)).toBe('a c b')
  expect(await show(['b', 'c'], true)).toBe('c b')
  expect(await show(['b', 'c'], false)).toBe('b c')
})
