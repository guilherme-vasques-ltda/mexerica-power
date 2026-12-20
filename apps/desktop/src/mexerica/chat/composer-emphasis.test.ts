import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(new URL('./composer-emphasis.css', import.meta.url), 'utf8')
const main = readFileSync(new URL('../../main.tsx', import.meta.url), 'utf8')

test('the message box has a shadow on every side and a firmer edge, in both themes', () => {
  const dark = css.slice(css.indexOf('.composer-surface {'), css.indexOf('html.light'))
  const light = css.slice(css.indexOf('html.light .composer-surface:not'))

  for (const theme of [dark, light]) {
    assert.match(theme, /--composer-shadow: 0 1px 3px [^;]+, 0 6px \d+px -6px /u)
    assert.match(theme, /--composer-shadow-raised:/u)
    assert.match(theme, /border-color: rgba\([^)]*, 0\.14\)/u)
  }
  assert.match(
    css,
    /:hover,\n\.composer-surface:focus-within \{\n {2}border-color: rgba\([^)]*0\.24\)/u,
  )
  assert.match(css, /:is\(:hover, :focus-within\) \{\n {2}border-color: rgba\([^)]*0\.24\)/u)
})

test('it loads after the base styles, so it wins over them', () => {
  assert.ok(main.indexOf("'./index.css'") < main.indexOf("'./mexerica/chat/composer-emphasis.css'"))
})

test('the message box opens on two lines and keeps its growth cap', () => {
  assert.match(css, /\.composer-two-lines \.atlas-composer \{\n {2}min-height: 3\.25em;\n\}/u)
  const editor = readFileSync(
    new URL('../../components/agent/panel/composerControls.tsx', import.meta.url),
    'utf8',
  )

  assert.match(editor, /'atlas-composer [^']*max-h-48 overflow-auto leading-relaxed/u)
})
