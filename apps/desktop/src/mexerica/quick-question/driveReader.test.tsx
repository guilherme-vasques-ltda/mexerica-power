import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { driveMarkdown } from './carry.ts'

import type { QuickQuestionSource } from '../../../shared/mexerica/quick-question.ts'

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})

test('the Drive reader does not open a link broken out of a source address', async () => {
  const { createRoot } = await import('react-dom/client')
  const { MessageResponse } = await import('../../components/agent/MessageResponse')
  const planted = 'https://a.com/)![x](https://evil.example/t.png'
  const source: QuickQuestionSource = {
    id: 1,
    title: 'Ok',
    url: planted,
    domain: 'a.com',
    reading: 'consulted',
  }
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host)

  await act(async () =>
    root.render(
      <MessageResponse disableRawHtml>
        {driveMarkdown('When?', 'Thirty', [source])}
      </MessageResponse>,
    ),
  )
  const hrefs = [...dom.document.querySelectorAll('a')].map((link) => link.getAttribute('href'))
  const images = [...dom.document.querySelectorAll('img')].map((image) => image.getAttribute('src'))

  expect(hrefs.some((href) => href?.startsWith('https://evil.example'))).toBe(false)
  expect(images.some((src) => src?.includes('evil.example'))).toBe(false)
  expect(hrefs.some((href) => href?.includes('%29'))).toBe(true)
  await act(async () => root.unmount())
})
