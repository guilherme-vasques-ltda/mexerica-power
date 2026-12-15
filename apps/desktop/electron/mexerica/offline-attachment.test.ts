import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('a queued file is pinned to its bytes even if a replacement has the same size and time', async () => {
  const module = await import('./offline-attachment.ts').catch(() => null)

  assert.ok(module, 'offline attachment validation is missing')
  const dir = mkdtempSync(join(tmpdir(), 'attachment-fixture-'))
  const path = join(dir, 'fixture.txt')
  const stamp = new Date(1_700_000_000_000)

  try {
    writeFileSync(path, 'hello')
    utimesSync(path, stamp, stamp)
    const item = await module.snapshotOfflineAttachment(path)

    assert.equal(item.size, 5)
    assert.equal(item.sha256.length, 64)
    await module.verifyOfflineAttachment(item)
    writeFileSync(path, 'world')
    utimesSync(path, stamp, stamp)
    assert.equal(statSync(path).mtimeMs, item.mtimeMs)
    await assert.rejects(module.verifyOfflineAttachment(item), {
      message: 'The selected file changed',
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the durable attachment projection does not carry transfer authority', async () => {
  const { offlineAttachmentMetadata } = await import('./offline-attachment.ts')
  const source = {
    path: 'fixture.txt',
    uploadId: 'fixture-id',
    size: 12,
    mtimeMs: 10,
    sha256: 'a'.repeat(64),
  }

  const transport = {
    ...source,
    uploadUrl: 'fixture-ephemeral',
    headers: { authorization: 'fixture-ephemeral' },
  }

  assert.deepEqual(offlineAttachmentMetadata(transport), source)
})
