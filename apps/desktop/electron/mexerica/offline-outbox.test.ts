import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const scope = { userId: 'owner', hub: 'hub-a', teamId: 'team-a', sessionId: 'session-a' }
const secretText = 'fixture message to preserve'
const codec = {
  seal: (plain: string) => Buffer.from(Uint8Array.from(Buffer.from(plain), (byte) => byte ^ 0x55)),
  open: (sealed: Buffer) => Buffer.from(Uint8Array.from(sealed, (byte) => byte ^ 0x55)).toString(),
}

test('reload retains encrypted messages only for the original scope and claims once in FIFO order', async () => {
  const loaded = await import('./offline-outbox.ts').catch(() => null)

  assert.ok(loaded, 'encrypted outbox is missing')
  const root = mkdtempSync(join(tmpdir(), 'outbox-fixture-'))

  try {
    const outbox = loaded.offlineOutbox(root, codec)
    const first = await outbox.enqueue(scope, secretText)
    const second = await outbox.enqueue(scope, 'second fixture')
    const reopened = loaded.offlineOutbox(root, codec)
    const scopes = [
      { ...scope, hub: 'hub-b' },
      { ...scope, userId: 'other' },
      { ...scope, teamId: 'other' },
      { ...scope, sessionId: 'other' },
    ]

    for (const other of scopes) assert.deepEqual(await reopened.list(other), [])
    for (const file of readdirSync(root)) {
      assert.ok(!readFileSync(join(root, file)).includes(secretText))
    }
    assert.equal(await reopened.claim(scope, second.id), null)
    const attempts = await Promise.all([
      reopened.claim(scope, first.id),
      reopened.claim(scope, first.id),
    ])

    assert.equal(attempts.filter(Boolean).length, 1)
    assert.equal((await reopened.list(scope))[0]?.state, 'unconfirmed')
    assert.equal(await reopened.claim(scope, first.id), null)
    assert.equal(await reopened.claim(scope, second.id), null)
    await reopened.remove(scope, first.id)
    assert.equal((await reopened.claim(scope, second.id))?.id, second.id)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
