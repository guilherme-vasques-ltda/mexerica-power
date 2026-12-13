// Review a candidate in isolation. Never update pins or write an executable into the app.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { enginePackage, engineVersion } from '../../../electron/main/mexerica/engine/inventory.ts'

import { collectSources } from './archives.mjs'
import { compile } from './prepare.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function fingerprint() {
  const root = await mkdtemp(path.join(await realpath(os.tmpdir()), 'engine-review-'))

  try {
    const notices = await collectSources(root)
    const bytes = await compile(root)

    return {
      version: engineVersion,
      bytes: bytes.length,
      sha256: sha256(bytes),
      noticesSha256: sha256(notices),
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

for (const [name, source] of Object.entries(enginePackage.sources)) {
  if (name.startsWith('@earendil-works/pi-')) assert.equal(source.version, engineVersion)
}
const first = await fingerprint()
assert.deepEqual(await fingerprint(), first, 'Candidate builds disagree')
console.log(JSON.stringify(first))
