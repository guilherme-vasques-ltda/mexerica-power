// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { strToU8, zipSync } from 'fflate'

import { readBotBundle } from '@/lib/agent/bot-import/archive'

const bot = { key: 'scribe', name: 'Scribe', instructions: 'Write release notes.' }
const bundle = (extra: object = {}) => ({
  format: 'nuphos-bot-bundle',
  version: 1,
  source: { application: 'grok-bot', exportedAt: '2026-12-27T00:00:00Z' },
  bots: [bot],
  ...extra,
})
const read = (manifest: object, files: Record<string, Uint8Array> = {}) =>
  readBotBundle(zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), ...files }))

test('a file of a later version is refused by name, even with fields this version lacks', async () => {
  await expect(read(bundle({ version: 2, later: { field: true } }))).rejects.toMatchObject({
    status: 400,
    code: 'unsupported_bundle_version',
    message:
      'This file uses format version 2, and this Mexerica server reads version 1. Update the server, then import the file again.',
    details: { version: 2, supported: 1 },
  })
})

// No update can make these readable. 1e999 is valid JSON that parses to Infinity.
test.each(['0', '-1', '1.5', '1e999', '"2"', 'null'])(
  'version %s is a broken file, not a later version',
  async (version) => {
    const manifest = JSON.stringify(bundle()).replace('"version":1', `"version":${version}`)

    await expect(readBotBundle(zipSync({ 'manifest.json': strToU8(manifest) }))).rejects.toThrow(
      'manifest does not match nuphos-bot-bundle version 1',
    )
  },
)
