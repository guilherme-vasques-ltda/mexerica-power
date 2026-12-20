import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { themes } from '../packages/design-tokens/src/tokens.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

test('design/tokens.json matches the code it is generated from', () => {
  const output = execFileSync(
    process.execPath,
    [join(root, 'design/gerar-tokens.mjs'), '--check'],
    { cwd: root, encoding: 'utf8', stdio: 'pipe' },
  )

  assert.match(output, /confere/)
})

test('DESIGN.md documents every colour token', () => {
  const design = readFileSync(join(root, 'DESIGN.md'), 'utf8')
  const missing = Object.keys(themes.dark).filter(
    (name) => !name.startsWith('avatar.') && !design.includes(`\`${name}\``),
  )

  assert.deepEqual(missing, [])
})
