import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { copyBrandAssets } from './copy-brand-assets.ts'

const BRAND = fileURLToPath(new URL('../../../brand', import.meta.url))
let output = ''

// A folder of its own for each test, so none depends on what another one copied.
beforeEach(() => {
  output = mkdtempSync(path.join(tmpdir(), 'mexerica-brand-'))
})
afterEach(() => rmSync(output, { recursive: true, force: true }))

const listing = () => (readdirSync(output, { recursive: true }) as string[]).sort()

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

test('copying twice leaves the same files as copying once', () => {
  copyBrandAssets(BRAND, output)
  const once = listing()

  copyBrandAssets(BRAND, output)

  assert.deepEqual(listing(), once)
})

test('a file left over from an earlier copy is cleared', () => {
  copyBrandAssets(BRAND, output)
  writeFileSync(path.join(output, 'logo', 'retired.svg'), '<svg/>')

  copyBrandAssets(BRAND, output)

  assert.ok(!existsSync(path.join(output, 'logo', 'retired.svg')))
})

test('a missing brand folder says where it looked', () => {
  assert.throws(() => copyBrandAssets(path.join(output, 'nowhere'), output), /brand\/ not found at/)
})

test('files outside the list are not copied', () => {
  copyBrandAssets(BRAND, output)

  assert.ok(!existsSync(path.join(output, 'logo', 'LEIA-ME.txt')))
  assert.ok(!existsSync(path.join(output, 'LEIA-ME.txt')))
  assert.ok(!existsSync(path.join(output, 'mexeriquinhas/base/referencia.png')))
  assert.deepEqual(readdirSync(output).sort(), ['logo', 'mexeriquinhas'])
  assert.equal(readdirSync(path.join(output, 'logo')).length, 4)
})
