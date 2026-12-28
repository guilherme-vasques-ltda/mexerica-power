import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { desktopUpdates } from '../../electron/mexerica/desktop-update-channel.ts'

test('the Desktop package publishes updates only to the Mexerica download site', () => {
  const manifest: { build: { publish: unknown } } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  )

  assert.deepEqual(manifest.build.publish, {
    provider: 'generic',
    url: desktopUpdates.url,
  })
})

test('a clean Desktop launch uses the Mexerica server', async (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'mexerica-default-server-'))

  context.after(() => rmSync(dir, { recursive: true, force: true }))
  process.env.NUPHOS_CLI_CONFIG = join(dir, 'cli.yaml')
  delete process.env.NUPHOS_API_URL
  delete process.env.ATLAS_API_URL

  const { apiUrl } = await import('../../electron/api-endpoint.ts')

  assert.equal(apiUrl(), 'https://api.mexerica.app')
})
