import assert from 'node:assert/strict'
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { offlineDeliveryModel } from './offline-delivery-model.ts'

import type { DeliveryDraft, DeliveryPorts } from './offline-delivery-model.ts'

test('encrypted reload restores the first conversation and the same file and message identities', async () => {
  const root = mkdtempSync(join(tmpdir(), 'delivery-fixture-'))
  const path = join(root, 'sealed')
  const key = randomBytes(32)
  const scope = {
    device: 'fixture-device',
    team: 'fixture-team',
    user: 'fixture-user',
    hub: 'fixture-hub',
  }
  const text = 'simulated private text'
  const file = {
    path: 'simulated/local-file.txt',
    sha256: 'a'.repeat(64),
    size: 4,
    mtimeMs: 1,
    uploadId: randomUUID(),
  }
  let online = false
  const files: string[] = []
  const messages: string[] = []
  const server: DeliveryPorts['server'] = {
    capabilities: async () => ({ uploads: 1, receipts: 1 }),
    verifyLocal: async () => true,
    verifyUpload: async () => ({ type: 'unknown' }),
    transfer: async (_, conversation, original) => {
      files.push(`${conversation}:${original.uploadId}`)

      return {
        id: 'fixture-group',
        uploadId: original.uploadId,
        length: original.size,
        sha256: original.sha256,
        expiresAt: 1000,
      }
    },
    receipt: async () => ({ type: 'unknown' }),
    submit: async (_, intent) => {
      messages.push(`${intent.conversationId}:${intent.id}`)
      assert.equal(intent.text, text)
      assert.deepEqual(intent.groups, ['fixture-group'])

      return { type: 'accepted', receipt: randomUUID() }
    },
  }

  function newDesktop() {
    function read(): DeliveryDraft[] {
      let data: Buffer

      try {
        data = readFileSync(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw error
      }
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))

      decipher.setAuthTag(data.subarray(12, 28))

      return JSON.parse(
        Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString(),
      ) as DeliveryDraft[]
    }
    function write(drafts: DeliveryDraft[]) {
      const nonce = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, nonce)
      const sealed = Buffer.concat([cipher.update(JSON.stringify(drafts)), cipher.final()])

      writeFileSync(path, Buffer.concat([nonce, cipher.getAuthTag(), sealed]), { mode: 0o600 })
    }

    return offlineDeliveryModel({
      now: () => 1,
      online: () => online,
      scope: () => ({ ...scope }),
      id: randomUUID,
      server,
      store: {
        async create(_, row) {
          write([...read(), row])

          return true
        },
        async list() {
          return read()
        },
        async replace(_, row, revision) {
          const existing = read()

          if (!existing.some((draft) => draft.id === row.id && draft.revision === revision))
            return false
          write(existing.map((draft) => (draft.id === row.id ? row : draft)))

          return true
        },
        async remove(_, id, revision) {
          const existing = read()

          if (!existing.some((draft) => draft.id === id && draft.revision === revision))
            return false
          write(existing.filter((draft) => draft.id !== id))

          return true
        },
      },
    })
  }

  try {
    const draft = await newDesktop().queue({ text, files: [file] })

    assert.ok(draft)
    const encrypted = readFileSync(path)

    assert.ok(!encrypted.includes(text))
    assert.ok(!encrypted.includes(file.path))
    online = true
    const reopened = newDesktop()
    const [item] = await reopened.list()

    assert.equal(item?.text, text)
    assert.equal(item?.conversationId, draft.conversationId)
    assert.equal(item?.files[0]?.selection.uploadId, file.uploadId)
    await reopened.flush(draft.id)
    await newDesktop().flush(draft.id)
    assert.deepEqual(files, [`${draft.conversationId}:${file.uploadId}`])
    assert.deepEqual(messages, [`${draft.conversationId}:${draft.id}`])
    assert.deepEqual(await reopened.list(), [])
    const after = readFileSync(path)

    assert.ok(after.length !== encrypted.length || !timingSafeEqual(after, encrypted))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
