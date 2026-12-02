import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { copyBrandAssets } from './copy-brand-assets.ts'

const BRAND = fileURLToPath(new URL('../../../brand', import.meta.url))
const output = mkdtempSync(path.join(tmpdir(), 'mexerica-brand-'))

after(() => rmSync(output, { recursive: true, force: true }))

test('the logos and the app icon are copied under logo/', () => {
  copyBrandAssets(BRAND, output)

  for (const file of [
    'mexerica-logo-claro.svg',
    'mexerica-logo-escuro.svg',
    'mexerica-simbolo.svg',
    'mexerica-icone.png',
  ])
    assert.ok(existsSync(path.join(output, 'logo', file)), file)
})

test('every mexeriquinha set is copied with its three sizes of frames', () => {
  copyBrandAssets(BRAND, output)
  const root = path.join(output, 'mexeriquinhas')

  assert.ok(existsSync(path.join(root, 'developer/128/trabalhando-1.webp')))
  const sets = readdirSync(root)

  assert.equal(sets.length, 22)
  for (const set of sets) {
    const files = ['64', '128', '256'].flatMap((size) => readdirSync(path.join(root, set, size)))

    assert.equal(files.length, 27, set)
    assert.deepEqual(readdirSync(path.join(root, set)).sort(), ['128', '256', '64'], set)
  }
})

test('copying twice does not fail', () => {
  assert.doesNotThrow(() => {
    copyBrandAssets(BRAND, output)
    copyBrandAssets(BRAND, output)
  })
})

test('files outside the list are not copied', () => {
  copyBrandAssets(BRAND, output)

  assert.ok(!existsSync(path.join(output, 'logo', 'LEIA-ME.txt')))
  assert.ok(!existsSync(path.join(output, 'LEIA-ME.txt')))
  assert.ok(!existsSync(path.join(output, 'mexeriquinhas/base/referencia.png')))
  assert.deepEqual(readdirSync(output).sort(), ['logo', 'mexeriquinhas'])
  assert.equal(readdirSync(path.join(output, 'logo')).length, 4)
})
