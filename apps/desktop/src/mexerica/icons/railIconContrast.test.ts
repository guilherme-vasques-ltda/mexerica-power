import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

import { RAIL_ICON_ACTIVE_DARK, RAIL_ICON_INACTIVE_TOKEN, RAIL_ICON_TONE } from './railIconTones.ts'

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

  test(`${name}: the icon in text.primary clears the floor on hovered and selected tiles`, () => {
    for (const state of ['state.hover', 'state.selected']) {
      for (const [part, alpha] of Object.entries(PARTS)) {
        const measured = ratio(theme, 'text.primary', tile(theme, state), alpha)
        const min = part === 'solid' ? floor.solid : floor.lighter

        assert.ok(measured >= min, `${name} ${state} ${part}: ${measured.toFixed(2)} < ${min}`)
      }
    }
  })
}

test('the rail uses the selected token instead of the hover token for its active pages', () => {
  const css = readFileSync(new URL('../shell/app-rail.css', import.meta.url), 'utf8')

  assert.match(
    css,
    /\.sidebar-page-indicator\.is-active,\s*\[data-app-rail\] \[data-rail-page\]\[aria-pressed='true'\] \{\s*background: var\(--sidebar-overlay-active\);/,
  )
  assert.notDeepEqual(tile(themes.light, 'state.selected'), tile(themes.light, 'state.hover'))
  assert.notDeepEqual(
    over(
      opaque(themes.dark, RAIL_ICON_ACTIVE_DARK.tile),
      opaque(themes.dark, 'surface.canvas'),
      RAIL_ICON_ACTIVE_DARK.tileAlpha,
    ),
    tile(themes.dark, 'state.hover'),
  )
})

/**
 * The dark theme's page shown is Orange on an Orange tile. The solid parts read as text
 * would (4.5:1); the lighter parts are graphics beside a tile that already marks the
 * state, so they need WCAG's 3:1 for non-text contrast.
 */
const ACTIVE_FLOOR = { solid: 4.5, lighter: 3 } as const

test('dark: every part of the Orange active icon clears the floor on its Orange tile', () => {
  const theme = themes.dark
  const tileColour = over(
    opaque(theme, RAIL_ICON_ACTIVE_DARK.tile),
    opaque(theme, 'surface.canvas'),
    RAIL_ICON_ACTIVE_DARK.tileAlpha,
  )

  for (const [part, alpha] of Object.entries(PARTS)) {
    const measured = ratio(theme, RAIL_ICON_ACTIVE_DARK.icon, tileColour, alpha)
    const min = part === 'solid' ? ACTIVE_FLOOR.solid : ACTIVE_FLOOR.lighter

    assert.ok(measured >= min, `dark active ${part}: ${measured.toFixed(2)} < ${min}`)
  }
})

test('dark: the active tile and icon are the measured Orange, scoped to the dark theme', () => {
  const css = readFileSync(new URL('../shell/ardosia.css', import.meta.url), 'utf8')
  const variable = (token: string) => `--color-${token.replace('.', '-')}`

  assert.ok(themes.dark[RAIL_ICON_ACTIVE_DARK.icon] === '#F58A1F', 'the icon is the brand Orange')
  assert.match(
    css,
    new RegExp(
      `background: rgba\\(var\\(${variable(RAIL_ICON_ACTIVE_DARK.tile)}\\), ${RAIL_ICON_ACTIVE_DARK.tileAlpha}\\)`,
    ),
  )
  assert.match(css, new RegExp(`color: rgb\\(var\\(${variable(RAIL_ICON_ACTIVE_DARK.icon)}\\)\\)`))
  for (const rule of css.split('}').filter((block) => block.includes('{'))) {
    const selectors = rule.slice(0, rule.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '')

    for (const selector of selectors.split(',')) {
      assert.match(
        selector.trim(),
        /^html:not\(\.light\)\s/,
        `not scoped to dark: ${selector.trim()}`,
      )
    }
  }
})

/*
 * The dark theme's other Orange highlight lives in the same `ardosia.css`: the selected row
 * of the list gets a 3px brand-Orange bar on its left edge.
 */
test('dark: the selected row carries a 3px brand-Orange bar at its left edge', () => {
  const css = readFileSync(new URL('../shell/ardosia.css', import.meta.url), 'utf8')

  assert.match(
    css,
    /html:not\(\.light\) \[data-sidebar-row\]\[data-selected-row\],\s*html:not\(\.light\) \[data-sidebar-row\]:not\(\[data-selected-row\]\) \[aria-current='page'\] \{[^}]*box-shadow: inset 3px 0 0 rgb\(var\(--color-line-brand\)\);/,
  )
  assert.equal(themes.dark['line.brand'], '#F58A1F')
})

test('dark: the bar stands out from the Orange tint of the row it marks (3:1)', () => {
  const theme = themes.dark
  const { color, alpha } = theme['state.selected'] as { color: string; alpha: number }

  for (const surface of ['surface.panel', 'surface.sheet', 'surface.canvas']) {
    const row = over(hex(color), opaque(theme, surface), alpha)
    const measured = contrast(opaque(theme, 'line.brand'), row)

    assert.ok(measured >= 3, `bar on the selected row over ${surface}: ${measured.toFixed(2)}`)
  }
})

test('the row surface and its button mark the selected state the bar hangs on', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

  assert.match(read('../../components/sidebar/SessionRowSurface.tsx'), /data-selected-row=\{/)
  assert.match(
    read('../../components/SidebarNavItem.tsx'),
    /aria-current=\{active \? 'page' : undefined\}/,
  )
})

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
