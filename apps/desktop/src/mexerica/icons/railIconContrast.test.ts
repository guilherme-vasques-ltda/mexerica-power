import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

import { RAIL_ICON_INACTIVE_TOKEN, RAIL_ICON_TONE } from './railIconTones.ts'

type Rgb = readonly [number, number, number]
type Theme = (typeof themes)['dark']

function hex(value: string): Rgb {
  const n = Number.parseInt(value.slice(1), 16)

  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function opaque(theme: Theme, name: string): Rgb {
  const value = theme[name]

  assert.equal(typeof value, 'string', `${name} is not an opaque colour`)

  return hex(value as string)
}

/** `fg` at `alpha` over `bg`, as the browser composites it. */
function over(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  const mix = (a: number, b: number) => a * alpha + b * (1 - alpha)

  return [mix(fg[0], bg[0]), mix(fg[1], bg[1]), mix(fg[2], bg[2])]
}

/** A translucent state token laid over the canvas: the tile behind a hovered or active button. */
function tile(theme: Theme, name: string): Rgb {
  const value = theme[name]

  assert.equal(typeof value, 'object', `${name} is not a translucent state`)

  const { color, alpha } = value as { color: string; alpha: number }

  return over(hex(color), opaque(theme, 'surface.canvas'), alpha)
}

function channel(c: number): number {
  const s = c / 255

  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)]

  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const PARTS = { solid: 1, mid: RAIL_ICON_TONE.mid, soft: RAIL_ICON_TONE.soft }

/** Per theme: the least contrast a solid and a lighter part of an inactive icon may have. */
const FLOOR = {
  dark: { solid: 7, lighter: 4.5 },
  light: { solid: 4.5, lighter: 3 },
} as const

function ratio(theme: Theme, token: string, background: Rgb, alpha: number): number {
  return contrast(over(opaque(theme, token), background, alpha), background)
}

for (const name of ['dark', 'light'] as const) {
  const theme = themes[name]
  const floor = FLOOR[name]

  test(`${name}: every part of an inactive rail icon clears the floor on the rail`, () => {
    const canvas = opaque(theme, 'surface.canvas')

    for (const [part, alpha] of Object.entries(PARTS)) {
      const measured = ratio(theme, RAIL_ICON_INACTIVE_TOKEN, canvas, alpha)
      const min = part === 'solid' ? floor.solid : floor.lighter

      assert.ok(measured >= min, `${name} ${part}: ${measured.toFixed(2)} < ${min}`)
    }
  })

  test(`${name}: the active icon, in text.primary, clears the floor on both active tiles`, () => {
    // Tabs mark the page shown with state.hover; Stats, Connectors and Settings with state.selected.
    for (const state of ['state.hover', 'state.selected']) {
      for (const [part, alpha] of Object.entries(PARTS)) {
        const measured = ratio(theme, 'text.primary', tile(theme, state), alpha)
        const min = part === 'solid' ? floor.solid : floor.lighter

        assert.ok(measured >= min, `${name} ${state} ${part}: ${measured.toFixed(2)} < ${min}`)
      }
    }
  })
}

test('the tones stay three distinct steps', () => {
  assert.ok(RAIL_ICON_TONE.soft < RAIL_ICON_TONE.mid && RAIL_ICON_TONE.mid < 1)
  assert.ok(RAIL_ICON_TONE.mid - RAIL_ICON_TONE.soft >= 0.12)
  assert.ok(1 - RAIL_ICON_TONE.mid >= 0.12)
})

test('the rail draws inactive icons in the token measured above', () => {
  const tailwind = `text-${RAIL_ICON_INACTIVE_TOKEN.split('.')[1]}`
  const css = readFileSync(
    new URL('../../components/sidebar/sidebar-pages.css', import.meta.url),
    'utf8',
  )
  const indicator = css.slice(css.search(/^\.sidebar-page-indicator \{/m))

  assert.match(
    indicator.slice(0, indicator.indexOf('}')),
    new RegExp(`color: rgb\\(var\\(--color-${RAIL_ICON_INACTIVE_TOKEN.replace('.', '-')}\\)\\)`),
  )

  for (const file of [
    '../shell/RailButton.tsx',
    '../../components/sidebar/SidebarStatsButton.tsx',
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')

    assert.match(
      source,
      new RegExp(`[ '\`]${tailwind}[ '\`]`),
      `${file} does not draw icons in ${tailwind}`,
    )
    assert.ok(!source.includes('text-tertiary'), `${file} still dims icons to text-tertiary`)
  }
})
