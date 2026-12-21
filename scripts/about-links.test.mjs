import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

test('native apps bundle the same official destinations as the desktop and extension', () => {
  const script = fileURLToPath(new URL('./mexerica/sync-about-links.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' })

  assert.equal(result.status, 0, result.error?.message ?? result.stderr)
})
