import { expect, test } from 'bun:test'

import { isDarkLogo } from './composio-logo-tone'

const dark = (body: string, type = 'image/svg+xml') =>
  isDarkLogo(type, new TextEncoder().encode(`<svg viewBox="0 0 9 9">${body}</svg>`))

test('a logo with only dark colours, or with none named, disappears on dark', () => {
  expect(dark('<path d="M0 0h9v9z"/>')).toBe(true)
  expect(dark('<path fill="#000" d="M0 0"/><path fill="#111827" stroke="none" d="M0 0"/>')).toBe(
    true,
  )
  expect(dark('<style>.a{fill:rgb(10, 12%, 20)}</style><path class="a" d="M0 0"/>')).toBe(true)
  expect(dark('<path style="fill:black !important" d="M0 0"/>')).toBe(true)
  expect(
    dark(
      '<clipPath id="a"><path fill="white" d="M0 0"/></clipPath><path fill="#081d34" d="M0 0"/>',
    ),
  ).toBe(true)
})

test('one lighter colour is enough to be seen', () => {
  expect(dark('<rect fill="black"/><path fill="white" d="M0 0"/>')).toBe(false)
  expect(dark('<path fill="#FF4A00" d="M0 0"/>')).toBe(false)
  expect(dark('<path fill="currentColor" color="#21c45d" d="M0 0"/>')).toBe(false)
  expect(dark('<stop stop-color="hsl(200 90% 60%)"/>')).toBe(false)
})

test('a picture, a logo with its own dark version, and what is not a vector are left alone', () => {
  expect(dark('<image href="data:image/png;base64,AA=="/>')).toBe(false)
  expect(
    dark('<style>path{fill:#000}@media (prefers-color-scheme:dark){path{fill:#fff}}</style>'),
  ).toBe(false)
  expect(dark('', 'image/png')).toBe(false)
  expect(isDarkLogo('image/svg+xml', new TextEncoder().encode('not a logo'))).toBe(false)
})

test('a hostile file does not hold the server', () => {
  const started = performance.now()

  dark('<mask fill='.repeat(20_000))
  dark(`<path fill="${' '.repeat(200_000)}`)
  expect(performance.now() - started).toBeLessThan(500)
})
