import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// A chain with one import that does not exist loads none of its tests, and only the nightly run
// would notice.
test('every end-to-end chain finds what it imports', (t) => {
  const chains = fileURLToPath(new URL('e2e/chains/', import.meta.url))
  const out = mkdtempSync(join(tmpdir(), 'e2e-chains-'))

  t.after(() => rmSync(out, { recursive: true, force: true }))
  const build = spawnSync(
    'bun',
    [
      'build',
      ...readdirSync(chains).map((chain) => join(chains, chain)),
      '--target=node',
      '--packages=external',
      `--outdir=${out}`,
    ],
    { encoding: 'utf8' },
  )

  assert.equal(build.status, 0, build.stderr)
})
