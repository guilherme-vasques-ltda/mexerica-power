// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { contrast, cssBlock, hex, over, resolve, tokenVariables } from './contrast.ts'

import type { Rgb, ThemeName } from './contrast.ts'

const states = readFileSync(new URL('./states.css', import.meta.url), 'utf8')
const marks = readFileSync(new URL('../plugins/provider-marks.css', import.meta.url), 'utf8')
const STATES = ['done', 'working', 'waiting', 'stopped', 'failed'] as const
const PROVIDERS = {
  capy: '111 165 133',
  devin: '98 155 218',
  cursor: '162 146 191',
  paradev: '173 159 83',
  t3: '171 122 197',
} as const

function variables(theme: ThemeName, css: string): Map<string, string> {
  const dark = cssBlock(css, 'html,\n.theme-dark')

  return new Map([
    ...tokenVariables(theme),
    ...dark,
    ...(theme === 'light' ? cssBlock(css, 'html.light') : []),
  ])
}

/** Where task states are read: the card, a hovered row and a column sit on these. */
function backgrounds(vars: Map<string, string>): Record<string, Rgb> {
  const sheet = resolve(vars, '--color-surface-sheet')
  const canvas = resolve(vars, '--color-surface-canvas')
  const selected = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(
    vars.get('--color-state-selected') ?? '',
  )

  assert.ok(selected)
  const [, r, g, b, a] = selected.map(Number)

  return {
    sheet,
    canvas,
    panel: resolve(vars, '--color-surface-panel'),
    raised: resolve(vars, '--color-surface-raised'),
    'selected over sheet': over([r, g, b], a, sheet),
    'selected over canvas': over([r, g, b], a, canvas),
  }
}

for (const theme of ['dark', 'light'] as const) {
  const vars = variables(theme, states)

  test(`${theme}: every task state reads as text, at rest, hovered and selected (4.5:1)`, () => {
    for (const state of STATES) {
      const text = resolve(vars, `--mx-state-${state}-text`)

      for (const [where, background] of Object.entries(backgrounds(vars))) {
        const ratio = contrast(text, background)

        assert.ok(ratio >= 4.5, `${theme} ${state} on ${where} is ${ratio.toFixed(2)}:1`)
      }
    }
  })

  test(`${theme}: the drop target outline stands out from the column and the card (3:1)`, () => {
    const outline = resolve(vars, '--mx-drop-outline')

    for (const where of ['canvas', 'sheet'] as const) {
      const ratio = contrast(outline, backgrounds(vars)[where])

      assert.ok(ratio >= 3, `${theme} drop outline on ${where} is ${ratio.toFixed(2)}:1`)
    }
  })

  test(`${theme}: provider monograms read as text on their tint`, () => {
    const markVars = variables(theme, marks)

    for (const [provider, tint] of Object.entries(PROVIDERS)) {
      const color = resolve(markVars, `--mx-mark-${provider}`)
      const [r, g, b] = tint.split(' ').map(Number)

      for (const where of ['sheet', 'canvas', 'panel'] as const) {
        const ratio = contrast(color, over([r, g, b], 0.14, backgrounds(vars)[where]))

        assert.ok(ratio >= 4.5, `${theme} ${provider} mark on ${where} is ${ratio.toFixed(2)}:1`)
      }
    }
  })
}

test('bars and dots keep the colours they had before this change', () => {
  const before = {
    dark: { working: '#3B6FD0', waiting: '#C2570C' },
    light: { working: '#3B6FD0', waiting: '#C2570C' },
  }

  for (const theme of ['dark', 'light'] as const) {
    const vars = variables(theme, states)

    for (const [state, color] of Object.entries(before[theme])) {
      assert.deepEqual(resolve(vars, `--mx-state-${state}-fill`), hex(color))
    }
    assert.equal(vars.get('--mx-state-done-fill'), 'var(--color-status-success)')
    assert.equal(vars.get('--mx-state-stopped-fill'), 'var(--color-text-tertiary)')
    assert.equal(vars.get('--mx-state-failed-fill'), 'var(--color-status-danger)')
  }
})

test('the dark monograms keep the colours they had before this change', () => {
  const vars = variables('dark', marks)
  const before = {
    capy: '#91BDA3',
    devin: '#91BCE8',
    cursor: '#B7AECB',
    paradev: '#C4BB85',
    t3: '#C8A9D8',
  }

  for (const [provider, color] of Object.entries(before)) {
    assert.deepEqual(resolve(vars, `--mx-mark-${provider}`), hex(color))
  }
})

test('no fixed state colour is left in the Projects stylesheet', () => {
  const css = readFileSync(new URL('../projects-area/projects-area.css', import.meta.url), 'utf8')

  for (const fixed of ['#c2570c', '#3b6fd0', '#f58b16'])
    assert.equal(css.includes(fixed), false, fixed)
})
