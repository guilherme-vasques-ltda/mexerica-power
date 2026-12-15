// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cssValue, cssVariable, themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

import { graphite, porcelain } from './classicPalettes.mjs'
import { contrast, cssBlock, hex, over } from './contrast.ts'

import type { Rgb } from './contrast.ts'

type Value = string | { color: string; alpha: number }
type Palette = Record<string, Value>

const css = readFileSync(new URL('./classic.css', import.meta.url), 'utf8')
const PAIRS = [
  ['Porcelain', porcelain as Palette, themes.light as Palette],
  ['Graphite', graphite as Palette, themes.dark as Palette],
] as const
const SURFACES = [
  'surface.canvas',
  'surface.panel',
  'surface.sheet',
  'surface.raised',
  'surface.sunken',
  'surface.hover',
]
const TEXT = ['text.primary', 'text.secondary', 'text.tertiary', 'text.link']
const STATUS = ['status.success', 'status.warning', 'status.danger', 'status.attention']

const rgb = (palette: Palette, key: string): Rgb => {
  const value = palette[key]

  assert.equal(typeof value, 'string', key)

  return hex(value as string)
}
const layered = (palette: Palette, key: string, surface: string): Rgb => {
  const value = palette[key] as { color: string; alpha: number }

  return over(hex(value.color), value.alpha, rgb(palette, surface))
}

for (const [name, palette, base] of PAIRS) {
  test(`${name} has every key of the theme it replaces, in the same format`, () => {
    assert.deepEqual(Object.keys(palette).sort(), Object.keys(base).sort())
    for (const key of Object.keys(base)) {
      assert.equal(typeof palette[key], typeof base[key], `${name} ${key} format`)
    }
  })

  test(`${name} keeps the Bots' avatar discs`, () => {
    for (const key of Object.keys(base).filter((k) => k.startsWith('avatar.'))) {
      assert.equal(palette[key], base[key], key)
    }
  })

  test(`${name}: text reads on every surface, hovered and selected row and muted fill`, () => {
    for (const text of TEXT) {
      for (const surface of SURFACES) {
        const ratio = contrast(rgb(palette, text), rgb(palette, surface))

        assert.ok(ratio >= 4.5, `${name} ${text} on ${surface} is ${ratio.toFixed(2)}:1`)
      }
      for (const surface of ['surface.canvas', 'surface.sheet']) {
        for (const state of ['state.hover', 'state.selected']) {
          const ratio = contrast(rgb(palette, text), layered(palette, state, surface))

          assert.ok(ratio >= 4.5, `${name} ${text} on ${state}/${surface} is ${ratio.toFixed(2)}:1`)
        }
      }
      for (const surface of [
        'surface.canvas',
        'surface.panel',
        'surface.sheet',
        'surface.raised',
      ]) {
        const ratio = contrast(rgb(palette, text), layered(palette, 'surface.muted', surface))

        assert.ok(ratio >= 4.5, `${name} ${text} on muted/${surface} is ${ratio.toFixed(2)}:1`)
      }
    }
  })

  test(`${name}: status colours read as text on the opaque surfaces`, () => {
    for (const status of STATUS) {
      for (const surface of SURFACES.filter((s) => s !== 'surface.hover')) {
        const ratio = contrast(rgb(palette, status), rgb(palette, surface))

        assert.ok(ratio >= 4.5, `${name} ${status} on ${surface} is ${ratio.toFixed(2)}:1`)
      }
    }
  })

  test(`${name}: labels on the action, error and attention fills`, () => {
    const inverse = rgb(palette, 'text.inverse')

    assert.ok(contrast(rgb(palette, 'action.primary'), inverse) >= 6.5)
    assert.ok(contrast(rgb(palette, 'status.danger'), inverse) >= 6.5)
    assert.ok(contrast(rgb(palette, 'status.attention'), inverse) >= 4.5)
  })

  test(`${name}: focus line and pending items stand out (3:1)`, () => {
    for (const surface of ['surface.canvas', 'surface.sheet', 'surface.raised']) {
      assert.ok(contrast(rgb(palette, 'line.focus'), rgb(palette, surface)) >= 3)
      assert.ok(contrast(rgb(palette, 'action.primary'), rgb(palette, surface)) >= 3)
    }
    assert.ok(
      contrast(
        rgb(palette, 'status.attention'),
        layered(palette, 'state.selected', 'surface.sheet'),
      ) >= 4.5,
    )
  })
}

test('classic.css holds exactly the palettes, Graphite on dark and islands, Porcelain on light', () => {
  const expected = (palette: Palette) =>
    new Map(
      Object.entries(palette)
        .filter(([key]) => !key.startsWith('avatar.'))
        .map(([key, value]) => [cssVariable(key), cssValue(value)]),
    )

  assert.deepEqual(
    cssBlock(
      css,
      "html[data-mexerica-style='classic'],\nhtml[data-mexerica-style='classic'] .theme-dark",
    ),
    expected(graphite),
  )
  assert.deepEqual(cssBlock(css, "html.light[data-mexerica-style='classic']"), expected(porcelain))
})

test('the Classic task states use the approved colours and keep the drop outline visible', () => {
  const block = cssBlock(
    css,
    "html[data-mexerica-style='classic'],\nhtml[data-mexerica-style='classic'] .theme-dark,\nhtml.light[data-mexerica-style='classic']",
  )

  assert.equal(block.get('--mx-state-waiting-text'), 'var(--color-status-attention)')
  assert.equal(block.get('--mx-state-working-text'), 'var(--color-data-1)')
  assert.equal(block.get('--mx-drop-outline'), 'var(--color-action-primary)')
  assert.equal(block.get('--mx-brand'), 'var(--color-action-primary)')
})

/** Orange (hue 15–45°) strong enough to read as the brand. */
function isBrandOrange([r, g, b]: Rgb): boolean {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)

  if (max - min < 80 || max !== r) return false
  const hue = (60 * (g - b)) / (max - min)

  return hue >= 15 && hue <= 45
}

test('no fixed brand orange is left in our stylesheets', () => {
  const files = [
    '../projects-area/projects-area.css',
    '../plugins/plugins.css',
    '../plugins/provider-marks.css',
    '../shell/ardosia.css',
    '../berga/berga-row.css',
    './states.css',
  ]
  // The Mexerica values themselves, which classic.css overrides.
  const allowed = new Map([
    ['./states.css', ['245, 139, 22', '194, 87, 12', '255, 179, 107', '152, 62, 0']],
  ])

  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    const found = [
      ...[...source.matchAll(/#([0-9a-f]{6})\b/gi)].map((m) => ({ text: m[0], rgb: hex(m[0]) })),
      ...[...source.matchAll(/\b(\d{1,3})[ ,]+(\d{1,3})[ ,]+(\d{1,3})\b/g)].map((m) => ({
        text: m[0],
        rgb: [Number(m[1]), Number(m[2]), Number(m[3])] as Rgb,
      })),
    ].filter((c) => isBrandOrange(c.rgb) && !(allowed.get(file) ?? []).includes(c.text))

    assert.equal(
      /rgb\(var\(--mx-[\w-]+\) \//.test(source),
      false,
      `${file}: comma colour variables take rgba(var(--x), alpha)`,
    )
    assert.deepEqual(
      found.map((c) => c.text),
      [],
      `${file} has a fixed orange the Classic style cannot replace`,
    )
  }
})

test('the states with a Mexerica orange are all replaced under Classic', () => {
  const states = readFileSync(new URL('./states.css', import.meta.url), 'utf8')
  const mexerica = cssBlock(states, 'html,\n.theme-dark')
  const classic = cssBlock(
    css,
    "html[data-mexerica-style='classic'],\nhtml[data-mexerica-style='classic'] .theme-dark,\nhtml.light[data-mexerica-style='classic']",
  )

  for (const [name, value] of mexerica) {
    const parts = value.split(/[ ,]+/).map(Number)

    if (parts.length === 3 && isBrandOrange(parts as unknown as Rgb)) {
      assert.ok(classic.has(name), `${name} stays orange under Classic`)
    }
  }
})
