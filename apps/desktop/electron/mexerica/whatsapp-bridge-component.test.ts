// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  ensureWhatsappBridgeComponent,
  WHATSAPP_BRIDGE_SPEC,
  WHATSAPP_BRIDGE_VERSION,
} from './whatsapp-bridge-component.ts'

test('the bridge is pinned by version, checksum and size, with its license beside it', () => {
  const { bundled } = WHATSAPP_BRIDGE_SPEC

  assert.equal(bundled.version, WHATSAPP_BRIDGE_VERSION)
  assert.deepEqual(
    bundled.files.map((file) => file.name),
    ['host.mjs', 'LICENSE'],
  )
  for (const file of bundled.files) {
    assert.match(file.sha256, /^[a-f0-9]{64}$/u)
    assert.ok(file.size > 0 && file.size <= WHATSAPP_BRIDGE_SPEC.maxFileBytes)
  }
  assert.match(
    WHATSAPP_BRIDGE_SPEC.extras?.(bundled)['SOURCE.txt'] ?? '',
    /GPL-3\.0-only[\s\S]*Source code: https:\/\//u,
  )
})

test('a bridge download that does not match its pin is refused and nothing runs', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-component-'))
  const calls: string[] = []
  const fetchImpl = async (url: string) => {
    calls.push(url)
    const bytes = Buffer.from('// tampered\n')

    return {
      ok: !url.endsWith('.json') && !url.endsWith('.sig'),
      status: url.endsWith('.json') || url.endsWith('.sig') ? 404 : 200,
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    }
  }

  await assert.rejects(
    ensureWhatsappBridgeComponent(dir, { fetch: fetchImpl, base: 'https://example.invalid' }),
    /does not match its checksum/u,
  )
  assert.ok(
    calls.includes(
      `https://example.invalid/desktop/stable/whatsapp-bridge/${WHATSAPP_BRIDGE_VERSION}/host.mjs`,
    ),
  )
  assert.throws(() => readFileSync(path.join(dir, 'state.json')))
})
