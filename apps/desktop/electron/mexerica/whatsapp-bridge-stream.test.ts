// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { HostKeyError, whatsappHostKey, whatsappBridgeRoot } from './whatsapp-bridge-stream.ts'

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

test('an unopenable host key fails closed and is never replaced silently', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-host-key-'))
  const file = path.join(root, 'host-key.bin')
  const garbage = Buffer.alloc(80, 7)

  mkdirSync(root, { recursive: true })
  writeFileSync(file, garbage)

  assert.throws(() => whatsappHostKey(null, root), HostKeyError)
  assert.deepEqual(readFileSync(file), garbage)
})

test('a bridge component that cannot be provided closes the stream instead of hanging', async () => {
  const { WhatsappBridgeStream } = await import('./whatsapp-bridge-stream.ts')
  const stream = new WhatsappBridgeStream(async () => {
    throw new Error('component unavailable')
  })
  const closed = new Promise<void>((resolve) => stream.addEventListener('close', () => resolve()))

  await closed
  assert.equal(stream.readyState, 3)
})

test('on the Desktop, a bridge not installed from Plugins closes the stream and downloads nothing', async () => {
  const { whatsappBridgeStreams } = await import('./whatsapp-bridge-stream.ts')
  const root = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-not-installed-'))
  const component = path.join(root, 'component')
  const realFetch = globalThis.fetch
  let fetched = 0

  globalThis.fetch = (() => {
    fetched += 1

    return Promise.reject(new Error('no network in this test'))
  }) as typeof fetch
  try {
    const stream = whatsappBridgeStreams(path.join(root, 'sessions'), component).connectWhatsapp()

    await new Promise<void>((resolve) => stream.addEventListener('close', () => resolve()))
    assert.equal(stream.readyState, 3)
    assert.equal(fetched, 0)
    assert.equal(existsSync(component), false)
  } finally {
    globalThis.fetch = realFetch
  }
})
