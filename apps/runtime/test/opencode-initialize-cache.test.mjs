// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { openCodeInitializeCache } from '../image/opencode-session.mjs'

test('initialize cache only persists recognized metadata in an owner-only file', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'mexerica-initialize-cache-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const params = { protocolVersion: 1, _meta: { fixture: 'synthetic-private-value' } }
  const result = {
    protocolVersion: 1,
    agentInfo: { name: 'OpenCode', version: '1.0.0' },
    authMethods: [],
    agentCapabilities: { loadSession: true, sessionCapabilities: { list: {} } },
  }
  const cache = openCodeInitializeCache(home, 'fixture')
  assert.equal(cache.has(), false)
  cache.write(params, { ...result, authMethods: [{ name: 'synthetic-auth' }] })
  cache.write(params, { ...result, _meta: { fixture: 'synthetic-extra-field' } })
  assert.equal(openCodeInitializeCache(home, 'fixture').has(), false)
  cache.write(params, result)
  const file = join(home, '.cache', 'mexerica-runtime', 'opencode-initialize-v1.json')
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.doesNotMatch(await readFile(file, 'utf8'), /synthetic/u)
  assert.deepEqual(openCodeInitializeCache(home, 'fixture').read(params), result)
  assert.equal(openCodeInitializeCache(home, 'fixture').read({ protocolVersion: 1 }), undefined)
  assert.equal(openCodeInitializeCache(home, 'other-fixture').read(params), undefined)
})
