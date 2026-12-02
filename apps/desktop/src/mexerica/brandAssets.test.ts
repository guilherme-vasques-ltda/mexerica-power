import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { BRAND_APP_ICON, BRAND_SYMBOL, brandLogo } from './brandAssets.ts'

const SRC = fileURLToPath(new URL('..', import.meta.url))

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return sourceFiles(path)

    return /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

test('the logo follows the theme', () => {
  assert.ok(brandLogo('dark').endsWith('escuro.svg'))
  assert.ok(brandLogo('light').endsWith('claro.svg'))
})

test('every path points into the copied brand folder', () => {
  for (const path of [BRAND_SYMBOL, BRAND_APP_ICON, brandLogo('light'), brandLogo('dark')])
    assert.ok(path.startsWith('/mexerica/logo/'), path)
})

test('no source still shows the upstream icon or lockup', () => {
  const references = sourceFiles(SRC).flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line) =>
        /nuphos-icon\.png|nuphos-lockup/.test(line)
          ? [{ file: relative(SRC, file).split(sep).join('/'), line: line.trim() }]
          : [],
      ),
  )

  assert.deepEqual(references, [
    {
      file: 'views/bind-lark/steps.tsx',
      line: '<WizardDownloadLink href="/nuphos-icon.png" download="nuphos-logo.png">',
    },
  ])
})
