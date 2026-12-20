import assert from 'node:assert/strict'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import test from 'node:test'

const original = {
  hub: 'fixture-hub',
  account: 'fixture-account',
  team: 'fixture-team',
  conversation: 'fixture-chat',
  uploadId: 'fixture-upload',
}
const reference = {
  path: 'fixture/path.txt',
  uploadId: 'fixture-upload',
  size: 4,
  mtimeMs: 100,
  sha256: 'a'.repeat(64),
  uploadUrl: 'fixture-ephemeral',
  token: 'fixture-ephemeral',
}

function vault() {
  const key = randomBytes(32)
  const disk = new Map<string, Buffer>()
  const seal = (data: string) => {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    const bytes = Buffer.concat([cipher.update(data, 'utf8'), cipher.final()])

    return Buffer.concat([nonce, cipher.getAuthTag(), bytes])
  }
  const open = (value: Buffer) => {
    const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))

    cipher.setAuthTag(value.subarray(12, 28))

    return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString()
  }

  return { disk, seal, open }
}

test('only sealed attachment references are stored, never upload authority or plaintext fallback', async () => {
  const module = await import('./offline-attachment-lifecycle.ts').catch(() => null)

  assert.ok(module, 'dry local attachment lifecycle missing')
  const storage = vault()
  const write = (id: string, payload: Buffer) => storage.disk.set(id, payload)

  assert.equal(module.stageAttachmentReference(original, reference, null, write), false)
  assert.equal(storage.disk.size, 0)
  assert.equal(module.stageAttachmentReference(original, reference, storage.seal, write), true)
  const bytes = [...storage.disk.values()][0]!
  const stored = storage.open(bytes)

  assert.ok(!bytes.includes(reference.path))
  assert.ok(!stored.includes('fixture-ephemeral'))
  assert.ok(stored.includes(reference.path))
  assert.ok(stored.includes(reference.sha256))
})

test('completion, cancel, sign-out and team change clear only the affected references', async () => {
  const module = await import('./offline-attachment-lifecycle.ts').catch(() => null)

  assert.ok(module, 'dry local attachment lifecycle missing')
  const scopes = [
    ['this', original],
    ['other-upload', { ...original, uploadId: 'other-upload' }],
    ['other-chat', { ...original, conversation: 'other-chat' }],
    ['other-team', { ...original, team: 'other-team' }],
    ['other-account', { ...original, account: 'other-account' }],
    ['other-hub', { ...original, hub: 'other-hub' }],
  ] as const
  const remove = (reason: 'complete' | 'cancel' | 'sign_out' | 'switch_team') =>
    scopes
      .filter(([, scope]) => module.shouldEraseAttachmentReference(scope, original, reason))
      .map(([id]) => id)

  assert.deepEqual(remove('complete'), ['this'])
  assert.deepEqual(remove('cancel'), ['this'])
  assert.deepEqual(remove('sign_out'), ['this', 'other-upload', 'other-chat', 'other-team'])
  assert.deepEqual(remove('switch_team'), ['this', 'other-upload', 'other-chat'])
})
