// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Both sides of a component's signed feed (MEP-980): what the publish script uploads is what
// the app accepts and installs, and a feed the app would refuse never leaves the script.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ComponentStore } from '../../electron/mexerica/plugin-components.ts'
import { WHATSAPP_BRIDGE_SPEC } from '../../electron/mexerica/whatsapp-bridge-component.ts'

import { whatsappBridgePlan, withSignatures } from './publicar-downloads.mjs'

const BASE = 'https://example.invalid'
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const PUBLIC = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const PIN = { version: '0.1.0', hostSha256: '0'.repeat(64), licenseSha256: '0'.repeat(64) }

function siteOf(plan) {
  const site = new Map([...plan.files, ...plan.feeds].map((item) => [item.key, item.bytes]))

  return async (url) => {
    const bytes = site.get(url.slice(BASE.length + 1))

    return {
      ok: Boolean(bytes),
      status: bytes ? 200 : 404,
      arrayBuffer: async () => new Uint8Array(bytes ?? []).buffer,
    }
  }
}

test('what the publish script uploads is what the app installs', async () => {
  const plan = withSignatures(
    whatsappBridgePlan(Buffer.from('// bridge 0.2.0'), Buffer.from('GPL'), PIN, '0.2.0'),
    privateKey,
    PUBLIC,
  )
  const root = mkdtempSync(join(tmpdir(), 'mexerica-component-'))
  const store = new ComponentStore(WHATSAPP_BRIDGE_SPEC, root, {
    fetch: siteOf(plan),
    publicKey: PUBLIC,
    base: BASE,
  })

  assert.equal((await store.install()).installed?.version, '0.2.0')
  assert.equal(readFileSync(store.entry(), 'utf8'), '// bridge 0.2.0')
  assert.match(
    readFileSync(join(root, '0.2.0', 'SOURCE.txt'), 'utf8'),
    /0\.2\.0 \(GPL-3\.0-only\)/u,
  )
})

test('a feed signed with another key is refused by the app', async () => {
  const other = generateKeyPairSync('ed25519')
  const otherPublic = other.publicKey
    .export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64')
  const plan = withSignatures(
    whatsappBridgePlan(Buffer.from('// bridge 0.2.0'), Buffer.from('GPL'), PIN, '0.2.0'),
    other.privateKey,
    otherPublic,
  )
  const store = new ComponentStore(WHATSAPP_BRIDGE_SPEC, mkdtempSync(join(tmpdir(), 'mc-')), {
    fetch: siteOf(plan),
    publicKey: PUBLIC,
    base: BASE,
  })

  await assert.rejects(store.install(), /not signed with the release key/u)
})
