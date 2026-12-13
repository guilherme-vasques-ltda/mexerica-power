import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { hasAcpGateway, smokeOpenab } from './openab-acp.mjs'

test('only a build with the ACP gateway carries its names', () => {
  assert.ok(hasAcpGateway(Buffer.from('… OPENAB_ACP_ENABLED … acp_server …')))
  assert.ok(!hasAcpGateway(Buffer.from('… acp_server …')))
  assert.ok(!hasAcpGateway(Buffer.from('openab built with the default features')))
})

test(
  'the smoke test fails an openab that exits instead of listening',
  { skip: process.platform === 'win32' },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'openab-acp-test-'))
    const fake = join(dir, 'openab')

    writeFileSync(fake, '#!/bin/sh\necho "Error: no adapter configured" >&2\nexit 1\n')
    chmodSync(fake, 0o755)
    try {
      await assert.rejects(smokeOpenab(fake, { timeoutMs: 5_000 }), /no adapter configured/u)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  'the smoke test passes an openab whose gateway listens',
  { skip: process.platform === 'win32' },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'openab-acp-test-'))
    const fake = join(dir, 'openab')

    // Listens where GATEWAY_LISTEN says, as openab's gateway does.
    writeFileSync(
      fake,
      `#!/usr/bin/env node\nconst [host, port] = process.env.GATEWAY_LISTEN.split(':')\nrequire('node:net').createServer().listen(Number(port), host)\n`,
    )
    chmodSync(fake, 0o755)
    try {
      await smokeOpenab(fake, { timeoutMs: 10_000 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
