import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(new URL('./app-rail.css', import.meta.url), 'utf8')

test('where BERGA is offered the Bots tab gives way to the Mexerica symbol', () => {
  assert.match(
    css,
    /\[data-app-rail\]:has\(\[data-berga-rail\]\) \.sidebar-page-tab:has\(#sidebar-bots-tab\) \{\n {2}display: none;\n\}/u,
  )
})
