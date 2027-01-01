import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { embeddedFonts } from './fonts.ts'

const at = (folder: string) => fileURLToPath(new URL(folder, import.meta.url))

test('every font ships as data, under the names a screen may ask for', async () => {
  const css = await embeddedFonts({
    nunito: at('../../../node_modules/@fontsource-variable/nunito'),
    motion: at('../../../public/motion'),
  })

  for (const family of ['Nunito', 'Nunito Variable', 'Fraunces', 'Anton', 'Archivo Black'])
    assert.match(css, new RegExp(`font-family: ?'${family}'`, 'u'))
  assert.doesNotMatch(css, /url\((?!'?data:)/u)
})
