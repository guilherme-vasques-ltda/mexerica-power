import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

const dom = new Window()

Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })

const { ThemeProvider } = await import('./ThemeProvider.tsx')

test('isolated windows start with the app appearance and follow its updates', async () => {
  let update: ((dark: boolean) => void) | undefined
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(ThemeProvider, {
        isolated: true,
        appearance: {
          dark: true,
          subscribe(onDark) {
            update = onDark

            return () => {
              update = undefined
            }
          },
        },
        children: createElement('p', null, 'Skyberga'),
      }),
    ),
  )
  assert.equal(dom.document.documentElement.classList.contains('light'), false)
  await act(() => update?.(false))
  assert.equal(dom.document.documentElement.classList.contains('light'), true)
  await act(() => update?.(true))
  assert.equal(dom.document.documentElement.classList.contains('light'), false)
  await act(() => root.unmount())
  assert.equal(update, undefined)
})
