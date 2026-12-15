import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { DeliveryDraft } from '../../src/mexerica/files/offline-delivery-model.ts'

test('the lab persistence uses the secure adapter, survives reopening and wipes the exact departure scope', async () => {
  const module = await import('./offline-delivery-store.ts').catch(() => null)

  assert.ok(module, 'secure offline delivery store missing')
  const root = mkdtempSync(join(tmpdir(), 'offline-store-fixture-'))
  const scope = {
    device: 'fixture-device',
    hub: 'fixture-hub',
    user: 'fixture-user',
    team: 'fixture-team',
  }
  const draft: DeliveryDraft = {
    id: 'fixture-draft',
    conversationId: 'fixture-conversation',
    scope,
    status: 'waiting',
    revision: 0,
    text: 'text to keep private',
    files: [
      {
        status: 'pending',
        selection: {
          path: 'fixture/file.txt',
          uploadId: 'fixture-file',
          size: 4,
          mtimeMs: 1,
          sha256: 'a'.repeat(64),
        },
      },
    ],
  }
  const transform = (bytes: Buffer) => Buffer.from(Uint8Array.from(bytes, (byte) => byte ^ 0xa7))
  const cipher = {
    encryptString: (value: string) => transform(Buffer.from(value)),
    decryptString: (value: Buffer) => transform(value).toString(),
  }
  let canSeal = false
  const reopen = () => module.offlineDeliveryStore(root, () => (canSeal ? cipher : null))

  try {
    assert.equal(await reopen().create(scope, draft), false)
    assert.deepEqual(readdirSync(root), [])
    canSeal = true
    assert.equal(await reopen().create(scope, draft), true)
    assert.deepEqual(await reopen().list(scope), [draft])
    for (const path of readdirSync(root, { recursive: true })) {
      if (!String(path).endsWith('.sealed')) continue
      const buffer = readFileSync(join(root, String(path)))

      assert.ok(!buffer.includes(draft.text))
      assert.ok(!buffer.includes(draft.files[0]!.selection.path))
    }
    const next = { ...scope, team: 'other-team' }

    assert.equal(await reopen().create(next, { ...draft, id: 'other-draft', scope: next }), true)
    await reopen().erase(scope, 'switch_team')
    assert.deepEqual(await reopen().list(scope), [])
    assert.equal((await reopen().list(next)).length, 1)
    await reopen().erase(next, 'sign_out')
    assert.deepEqual(await reopen().list(next), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
