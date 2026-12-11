// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ensureWhatsappBridgeComponent } from './whatsapp-bridge-component.ts'

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const hostBytes = Buffer.from('// bridge\n')
const licenseBytes = Buffer.from('GPL-3.0 text\n')
const pins = {
  hostSha256: sha256(hostBytes),
  licenseSha256: sha256(licenseBytes),
  base: 'https://example.invalid/b',
}

function fakeFetch(calls: string[], host = hostBytes) {
  return async (url: string) => {
    calls.push(url)
    const bytes = url.endsWith('/LICENSE') ? licenseBytes : host

    return {
      ok: true,
      status: 200,
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    }
  }
}

test('downloads the pinned component once, with license and source note, then reuses it', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-component-'))
  const calls: string[] = []
  const fetchImpl = fakeFetch(calls)

  const program = await ensureWhatsappBridgeComponent(dir, fetchImpl, 5_000, pins)

  assert.equal(program, path.join(dir, 'host.mjs'))
  assert.deepEqual(readFileSync(program), hostBytes)
  assert.deepEqual(readFileSync(path.join(dir, 'LICENSE')), licenseBytes)
  assert.match(readFileSync(path.join(dir, 'SOURCE.txt'), 'utf8'), /GPL-3\.0-only/)
  assert.deepEqual(calls.sort(), [
    'https://example.invalid/b/LICENSE',
    'https://example.invalid/b/host.mjs',
  ])

  calls.length = 0
  assert.equal(await ensureWhatsappBridgeComponent(dir, fetchImpl, 5_000, pins), program)
  assert.deepEqual(calls, [])
})

test('a download that does not match its pin is refused and nothing is installed', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-component-'))
  const calls: string[] = []

  await assert.rejects(
    ensureWhatsappBridgeComponent(dir, fakeFetch(calls, Buffer.from('// tampered\n')), 5_000, pins),
    /does not match its pinned checksum/u,
  )
  assert.equal(existsSync(path.join(dir, 'host.mjs')), false)
})

test('an installed file that does not match its pin is refused, never replaced', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-component-'))
  const host = path.join(dir, 'host.mjs')
  const calls: string[] = []

  writeFileSync(host, 'tampered')

  await assert.rejects(
    ensureWhatsappBridgeComponent(dir, fakeFetch(calls), 5_000, pins),
    /does not match its pinned checksum/u,
  )
  assert.equal(readFileSync(host, 'utf8'), 'tampered')
  assert.deepEqual(calls, [])
})
