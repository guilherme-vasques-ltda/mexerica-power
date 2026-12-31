import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { PACKAGE_IDS } from '../../web/bot-template-packages.ts'

test('the page knows every Agent package the app carries', () => {
  const folder = join(import.meta.dirname, '../../electron/mexerica/bot-packages/packages')
  const carried = readdirSync(folder).map(
    (name) =>
      JSON.parse(readFileSync(join(folder, name, 'manifest.json'), 'utf8')).source.packageId,
  )

  assert.deepEqual([...PACKAGE_IDS].sort(), carried.sort())
})
