import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildMermaidConfig,
  buildMermaidThemeVariables,
  parseThemeKey,
  readDocumentThemeKey,
} from './mermaidTheme.ts'

import type { AppStyle } from '../theme/style.ts'
import type { ThemeMode } from './mermaidTheme.ts'

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/

test('buildMermaidThemeVariables fills every color token for light and dark across both styles', () => {
  const styles: AppStyle[] = ['mexerica', 'classic']
  const modes: ThemeMode[] = ['light', 'dark']

  for (const style of styles) {
    for (const mode of modes) {
      const vars = buildMermaidThemeVariables(mode, style)

      assert.equal(vars.darkMode, mode === 'dark')
      assert.equal(typeof vars.fontFamily, 'string')
      assert.ok((vars.fontFamily as string).includes('Nunito Variable'))

      for (const [key, value] of Object.entries(vars)) {
        if (key === 'darkMode' || key === 'fontFamily') continue
        assert.equal(typeof value, 'string', `${style}/${mode} ${key} should be a string`)
        assert.match(value as string, HEX_COLOR, `${style}/${mode} ${key} should be a hex color`)
      }
    }
  }
})

test('light and dark configs produce distinct surfaces and keep securityLevel strict', () => {
  const light = buildMermaidConfig('light')
  const dark = buildMermaidConfig('dark')

  assert.equal(light.theme, 'base')
  assert.equal(dark.theme, 'base')
  assert.equal(light.securityLevel, 'strict')
  assert.equal(dark.securityLevel, 'strict')
  assert.equal(light.startOnLoad, false)
  assert.equal(dark.startOnLoad, false)
  assert.notEqual(light.themeVariables?.background, dark.themeVariables?.background)
  assert.notEqual(light.themeVariables?.primaryTextColor, dark.themeVariables?.primaryTextColor)
})

function makeRoot(light: boolean, style: string | null): Element {
  return {
    classList: { contains: (name: string) => name === 'light' && light },
    getAttribute: (name: string) => (name === 'data-mexerica-style' ? style : null),
  } as unknown as Element
}

test('readDocumentThemeKey and parseThemeKey decode class and style attributes', () => {
  assert.equal(readDocumentThemeKey(makeRoot(false, null)), 'mexerica:dark')
  assert.equal(readDocumentThemeKey(makeRoot(true, null)), 'mexerica:light')
  assert.equal(readDocumentThemeKey(makeRoot(false, 'classic')), 'classic:dark')
  assert.equal(readDocumentThemeKey(makeRoot(true, 'classic')), 'classic:light')
  assert.deepEqual(parseThemeKey('classic:light'), { style: 'classic', mode: 'light' })
})
