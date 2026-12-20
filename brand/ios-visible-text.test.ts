import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const appSources = [
  'apps/ios/nuphos-ios',
  'apps/ios/Shared',
  'apps/ios/NuphosWidgets',
  'apps/ios/NuphosShare',
  'apps/ios/NuphosNotifications',
]

// A SwiftUI text the person reads: the literal passed to a view or a localized key.
const visibleLiteral =
  /\b(?:Text|Label|Button|navigationTitle|alert|confirmationDialog|LocalizedStringKey|String\(localized:)\(\s*"([^"]*)"/g

function swiftFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return swiftFiles(path)

    return entry.name.endsWith('.swift') ? [path] : []
  })
}

test('iOS screens never show the upstream product name', () => {
  const found = appSources.flatMap((dir) =>
    swiftFiles(join(root, dir)).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(visibleLiteral)]
        .filter((match) => /\bNuphos\b/.test(match[1] ?? ''))
        .map((match) => `${relative(root, file)}: ${match[1]}`),
    ),
  )

  assert.deepEqual(found, [])
})
