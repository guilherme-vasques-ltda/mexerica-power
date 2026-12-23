import { expect, test } from 'bun:test'

import { logoTone } from './composio-logo-tone'

const tone = (body: string, type = 'image/svg+xml') =>
  logoTone(type, new TextEncoder().encode(`<svg viewBox="0 0 9 9">${body}</svg>`))
const dark = (body: string, type?: string) => tone(body, type) === 'dark'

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

test('a logo with only light colours, named in every shape, disappears on light', () => {
  expect(tone('<path fill="white" d="M0 0"/>')).toBe('light')
  expect(tone('<path fill="#FFCC33" d="M0 0"/><circle fill="#fff" stroke="none"/>')).toBe('light')
  expect(tone('<style>.a{fill:#01ffa5}</style><path class="a" d="M0 0"/>')).toBe('light')
})

test('a light logo with anything seen on white has no tone', () => {
  expect(tone('<circle r="4"/><path fill="white" d="M0 0"/>')).toBeNull()
  expect(tone('<path fill="white" d="M0 0"/><path fill="currentColor" d="M0 0"/>')).toBeNull()
  expect(tone('<path fill="white" d="M0 0"/><path fill="#1877f2" d="M0 0"/>')).toBeNull()
})

test('a picture, a logo with its own dark version, and what is not a vector are left alone', () => {
  expect(dark('<image href="data:image/png;base64,AA=="/>')).toBe(false)
  expect(
    dark('<style>path{fill:#000}@media (prefers-color-scheme:dark){path{fill:#fff}}</style>'),
  ).toBe(false)
  expect(dark('', 'image/png')).toBe(false)
  expect(logoTone('image/svg+xml', new TextEncoder().encode('not a logo'))).toBeNull()
})

test('a hostile file does not hold the server', () => {
  const started = performance.now()

  dark('<mask fill='.repeat(20_000))
  tone('<path fill="white" '.repeat(20_000))
  dark(`<path fill="${' '.repeat(200_000)}`)
  expect(performance.now() - started).toBeLessThan(500)
})
