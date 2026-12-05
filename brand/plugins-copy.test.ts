import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { PLUGINS_BRAND_NAME } from '../apps/backend/src/mexerica/brand.ts'

test('native fallbacks for older servers use the same public connector brand', () => {
  const declarations = [
    ['../apps/ios/nuphos-ios/Services/NuphosAPIBase.swift', 'static let name'],
    [
      '../apps/android/app/src/main/java/ai/nuphos/android/mexerica/PluginsCopy.kt',
      'const val NAME',
    ],
    ['./plugins-copy.rs', 'const NAME: &str'],
  ] as const

  for (const [path, declaration] of declarations) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8')

    assert.ok(source.includes(`${declaration} = "${PLUGINS_BRAND_NAME}"`), path)
  }
})
