import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import config from '../../tailwind.config.js'

test('Nunito is the first sans font in Tailwind and in the base stylesheet', () => {
  const sans = config.theme.extend.fontFamily.sans

  assert.equal(sans[0], 'Nunito Variable')
  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

  assert.match(css, /font-family:\s*'Nunito Variable'/)
})

test('the font ships with the app instead of loading from the network', () => {
  const entry = readFileSync(new URL('../main.tsx', import.meta.url), 'utf8')

  assert.match(entry, /@fontsource-variable\/nunito/)
})
