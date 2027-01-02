import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  MutationObserver: dom.MutationObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
})

const { ThemeProvider } = await import('./ThemeProvider.tsx')

test('isolated windows start with the app appearance and follow its updates', async () => {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const html = dom.document.documentElement
  const theme = 'data-skyberga-app-theme'

  html.setAttribute(theme, 'dark')
  await act(() =>
    root.render(
      createElement(ThemeProvider, {
        isolated: true,
        followAppAppearance: true,
        children: createElement('p', null, 'Skyberga'),
      }),
    ),
  )
  assert.equal(html.classList.contains('light'), false)
  for (const value of ['light', 'dark']) {
    await act(async () => {
      html.setAttribute(theme, value)
      await dom.happyDOM.waitUntilComplete()
    })
    assert.equal(html.classList.contains('light'), value === 'light')
  }
  await act(() => root.unmount())
})
