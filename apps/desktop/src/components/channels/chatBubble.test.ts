// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import { mexericaLight } from '../../mexerica/theme/lightPalette.ts'

type Rgb = [number, number, number]

const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8')

/** Returns the declarations of the first exact `selector { ... }` rule in index.css. */
function block(selector: string): string {
  const pattern = new RegExp(
    `(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`,
  )
  const match = pattern.exec(css)

  assert.ok(match, `missing ${selector} in index.css`)
  const start = match.index + match[0].length

  return css.slice(start, css.indexOf('}', start))
}

function hex(value: string): Rgb {
  const clean = value.trim()

  assert.match(clean, /^#[0-9a-f]{6}$/i, `expected 6-digit hex, got ${clean}`)

  return [1, 3, 5].map((i) => Number.parseInt(clean.slice(i, i + 2), 16)) as Rgb
}

function rgbTriplet(rule: string, prop: string): Rgb {
  const match = new RegExp(`${prop}:\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)`).exec(rule)

  assert.ok(match, `missing ${prop} triplet`)

  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function propHex(rule: string, prop: string): Rgb {
  const match = new RegExp(`(?:^|;|\\s)${prop}:\\s*(#[0-9a-f]{6})\\b`, 'i').exec(rule)

  assert.ok(match, `missing ${prop} hex`)

  return hex(match[1])
}

const over = (top: Rgb, alpha: number, base: Rgb): Rgb =>
  top.map((c, i) => c * alpha + base[i] * (1 - alpha)) as Rgb

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255

    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)

  return (hi + 0.05) / (lo + 0.05)
}

test('outgoing user bubbles keep Espresso and Ardosia Slate contrast for Classic Light and Dark', () => {
  // Bot Chat (.user-message-bubble.chat-bubble-mine) inherits .user-message-bubble directly.
  assert.ok(!css.includes('.chat-bubble-mine'), 'separate .chat-bubble-mine override is back')

  const darkRule = block('.user-message-bubble')
  const lightRule = block('html.light .user-message-bubble')

  for (const [label, rule] of [
    ['dark', darkRule],
    ['light', lightRule],
  ] as const) {
    assert.ok(!/#000(?:000)?\b/i.test(rule), `${label} bubble must not use pure #000`)
    assert.ok(!/#2e2e2e\b/i.test(rule), `${label} bubble must not use legacy #2e2e2e`)
  }

  const darkBg = propHex(darkRule, 'background-color')
  const darkFg = propHex(darkRule, 'color')
  const darkSec = rgbTriplet(darkRule, '--color-text-secondary')
  const darkTer = rgbTriplet(darkRule, '--color-text-tertiary')

  // Ardosia cool slate: blue channel leads red and green.
  assert.ok(darkBg[2] >= darkBg[0] && darkBg[2] >= darkBg[1], 'dark bubble must be cool slate')
  assert.ok(
    contrast(darkFg, darkBg) >= 7.0,
    `dark primary contrast ${contrast(darkFg, darkBg).toFixed(2)}:1`,
  )
  assert.ok(
    contrast(darkSec, darkBg) >= 4.5,
    `dark secondary contrast ${contrast(darkSec, darkBg).toFixed(2)}:1`,
  )
  assert.ok(
    contrast(darkTer, darkBg) >= 4.5,
    `dark tertiary contrast ${contrast(darkTer, darkBg).toFixed(2)}:1`,
  )
  assert.notDeepEqual(darkBg, hex(String(themes.dark['surface.sheet'])))

  const darkAgent = themes.dark['state.selected'] as { color: string; alpha: number }
  const darkAgentOverSheet = over(
    hex(darkAgent.color),
    darkAgent.alpha,
    hex(String(themes.dark['surface.sheet'])),
  )

  assert.notDeepEqual(darkBg, darkAgentOverSheet.map(Math.round))

  const lightBg = propHex(lightRule, 'background-color')
  const lightFg = propHex(lightRule, 'color')
  const lightSec = rgbTriplet(lightRule, '--color-text-secondary')
  const lightTer = rgbTriplet(lightRule, '--color-text-tertiary')

  // Cream warm Espresso: red > green > blue.
  assert.ok(
    lightBg[0] > lightBg[1] && lightBg[1] > lightBg[2],
    'light bubble must be warm Espresso',
  )
  assert.ok(
    contrast(lightFg, lightBg) >= 7.0,
    `light primary contrast ${contrast(lightFg, lightBg).toFixed(2)}:1`,
  )
  assert.ok(
    contrast(lightSec, lightBg) >= 7.0,
    `light secondary contrast ${contrast(lightSec, lightBg).toFixed(2)}:1`,
  )
  assert.ok(
    contrast(lightTer, lightBg) >= 7.0,
    `light tertiary contrast ${contrast(lightTer, lightBg).toFixed(2)}:1`,
  )

  for (const surface of ['surface.canvas', 'surface.sheet', 'surface.raised'] as const) {
    const ratio = contrast(lightBg, hex(String(themes.light[surface])))

    assert.ok(ratio >= 7.0, `light bubble vs ${surface}: ${ratio.toFixed(2)}:1`)
  }

  const lightAgent = themes.light['state.selected'] as { color: string; alpha: number }
  const lightAgentOverSheet = over(
    hex(lightAgent.color),
    lightAgent.alpha,
    hex(String(themes.light['surface.sheet'])),
  )

  assert.notDeepEqual(lightBg, lightAgentOverSheet.map(Math.round))
})

test('Mexerica Light shares a peach outgoing bubble with readable text in Task and Bot Chat', () => {
  const selector =
    "html.light:not([data-mexerica-style='classic'])\n    .user-message-bubble:not(.theme-dark, .theme-dark *)"
  const rule = block(selector)

  assert.match(rule, /background-color: var\(--color-state-selected\)/)
  assert.match(rule, /(?:^|\s)color: rgb\(var\(--color-text-primary\)\)/)
  for (const token of ['base', 'primary', 'secondary', 'tertiary']) {
    assert.ok(rule.includes(`--color-text-${token}: inherit;`))
  }

  const state = mexericaLight['state.selected'] as { color: string; alpha: number }
  const sheet = hex(String(mexericaLight['surface.sheet']))
  const fill = over(hex(state.color), state.alpha, sheet)
  const chipFill = over(hex(state.color), state.alpha, fill)
  const primary = hex(String(mexericaLight['text.primary']))
  const mentionHover = over(primary, 0.18, fill)

  assert.ok(fill[0] > fill[1] && fill[1] > fill[2] && fill[2] >= 225)
  assert.ok(contrast(fill, sheet) > 1.1, 'outgoing fill should be visually distinct from the sheet')
  assert.ok(contrast(primary, mentionHover) >= 4.5, 'mention label on hover')
  for (const token of ['text.primary', 'text.secondary', 'text.tertiary']) {
    const ink = hex(String(mexericaLight[token]))

    assert.ok(contrast(ink, fill) >= (token === 'text.primary' ? 7 : 4.5), token)
    assert.ok(contrast(ink, chipFill) >= 4.5, `${token} on a selected resource chip`)
  }
})
