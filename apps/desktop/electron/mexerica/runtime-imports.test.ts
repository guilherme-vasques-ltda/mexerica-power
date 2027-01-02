import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The app bundles what it imports from the runtime image. A file there that only exists once an
// adapter is staged (such as secret-rule.mjs) stops the app from building.
const electron = fileURLToPath(new URL('..', import.meta.url))
const IMPORT = /(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)'(\.{1,2}\/[^']+)'/gmu
const importsOf = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(IMPORT)].map((found) =>
    path.resolve(path.dirname(file), found[1]!),
  )

test('everything the app takes from the runtime image is there to be bundled', () => {
  const sources = readdirSync(electron, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => path.join(electron, name))
  const inImage = (file: string) => file.includes(`${path.sep}runtime${path.sep}image${path.sep}`)
  const seen = new Set<string>()
  const waiting = sources.flatMap(importsOf).filter(inImage)

  assert.ok(waiting.length)
  while (waiting.length) {
    const file = waiting.pop()!

    if (seen.has(file)) continue
    seen.add(file)
    assert.ok(existsSync(file), `missing: ${path.relative(electron, file)}`)
    // The app's build turns the file into a `data:` address, which fails as the app opens.
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      /new URL\('\.[^']*\.[cm]?js', import\.meta\.url\)/u,
      path.relative(electron, file),
    )
    waiting.push(...importsOf(file))
  }
})
