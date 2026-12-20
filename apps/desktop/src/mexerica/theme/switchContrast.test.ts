import assert from 'node:assert/strict'
import { test } from 'node:test'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'

import { graphite, porcelain } from './classicPalettes.ts'
import { contrast, hex } from './contrast.ts'
import { lightOverrides } from './lightPalette.ts'

import type { Theme } from '../../../../../packages/design-tokens/src/tokens.mjs'

function opaque(theme: Theme, token: string): string {
  const value = theme[token]

  assert.equal(typeof value, 'string', `expected opaque hex for ${token}`)

  return value as string
}

const ALL_THEMES: readonly (readonly [string, Theme])[] = [
  ['mexerica-dark', themes.dark],
  ['mexerica-light', { ...themes.light, ...lightOverrides }],
  ['classic-dark', graphite],
  ['classic-light', porcelain],
]

test('Switch off-track outline, off-knob, and on-knob clear WCAG 3:1 non-text contrast in all 4 themes', () => {
  for (const [name, theme] of ALL_THEMES) {
    const offOutline = contrast(
      hex(opaque(theme, 'text.tertiary')),
      hex(opaque(theme, 'surface.sheet')),
    )
    const offKnob = contrast(
      hex(opaque(theme, 'text.secondary')),
      hex(opaque(theme, 'surface.sunken')),
    )
    const onKnob = contrast(
      hex(opaque(theme, 'text.inverse')),
      hex(opaque(theme, 'action.primary')),
    )
    const onTrack = contrast(
      hex(opaque(theme, 'action.primary')),
      hex(opaque(theme, 'surface.sheet')),
    )

    assert.ok(offOutline >= 3, `${name} switch off-outline: ${offOutline.toFixed(2)}:1`)
    assert.ok(offKnob >= 3, `${name} switch off-knob: ${offKnob.toFixed(2)}:1`)
    assert.ok(onKnob >= 3, `${name} switch on-knob: ${onKnob.toFixed(2)}:1`)
    assert.ok(onTrack >= 3, `${name} switch on-track: ${onTrack.toFixed(2)}:1`)
  }
})
