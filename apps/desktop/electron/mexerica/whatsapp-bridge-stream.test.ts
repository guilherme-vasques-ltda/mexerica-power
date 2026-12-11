// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { whatsappHostKey, whatsappBridgeRoot } from './whatsapp-bridge-stream.ts'

test('the machine key derives a stable host key', () => {
  const one = whatsappHostKey('machine-1')
  const two = whatsappHostKey('machine-1')
  const other = whatsappHostKey('machine-2')

  assert.equal(one.length, 32)
  assert.deepEqual(one, two)
  assert.notDeepEqual(one, other)
})

test('without a machine key the host key is generated once and kept owner-only', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-host-key-'))
  const home = path.join(dir, 'home')

  // The default root is under the home folder; point HOME at the temp dir for this process.
  const previous = process.env.HOME

  process.env.HOME = home
  try {
    const one = whatsappHostKey()
    const two = whatsappHostKey()

    assert.deepEqual(one, two)
    const file = path.join(whatsappBridgeRoot(home), 'host-key.bin')

    assert.ok(existsSync(file))
    assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.ok(readFileSync(file).length >= 32)
  } finally {
    if (previous === undefined) delete process.env.HOME
    else process.env.HOME = previous
  }
})

test('a bridge program that is missing closes the stream instead of hanging', async () => {
  const { WhatsappBridgeStream } = await import('./whatsapp-bridge-stream.ts')
  const stream = new WhatsappBridgeStream(path.join(tmpdir(), 'no-such-bridge.mjs'))
  const closed = new Promise<void>((resolve) => stream.addEventListener('close', () => resolve()))

  await closed
  assert.equal(stream.readyState, 3)
})
