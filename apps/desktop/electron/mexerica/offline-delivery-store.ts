import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { offlineAttachmentMetadata } from './offline-attachment.ts'
import { deliveryExecution } from '../../src/mexerica/files/offline-delivery-model.ts'

import type {
  DeliveryDraft,
  DeliveryPorts,
  DeliveryScope,
} from '../../src/mexerica/files/offline-delivery-model.ts'

type Cipher = { encryptString(value: string): Buffer; decryptString(value: Buffer): string }
const locks = new Map<string, Promise<unknown>>()
const hash = (keys: string[]) => createHash('sha256').update(JSON.stringify(keys)).digest('hex')
const accountKey = (scope: DeliveryScope) => hash([scope.device, scope.hub, scope.user])
const teamKey = (scope: DeliveryScope) => hash([scope.team])

function safeDraft(row: DeliveryDraft): DeliveryDraft {
  const { id, conversationId, scope, status, revision, text } = row
  const { device, hub, user, team } = scope

  return {
    id,
    conversationId,
    scope: { device, hub, user, team },
    status,
    revision,
    text,
    ...(row.execution ? { execution: deliveryExecution(row.execution) } : {}),
    files: row.files.map(({ status, selection, upload }) => ({
      status,
      selection: offlineAttachmentMetadata(selection),
      ...(upload
        ? {
            upload: {
              id: upload.id,
              uploadId: upload.uploadId,
              sha256: upload.sha256,
              length: upload.length,
              expiresAt: upload.expiresAt,
            },
          }
        : {}),
    })),
  }
}

export function offlineDeliveryStore(
  root: string,
  getCipher: () => Cipher | null,
): DeliveryPorts['store'] & {
  erase(scope: DeliveryScope, reason: 'sign_out' | 'switch_team'): Promise<void>
} {
  const matches = (a: DeliveryScope, b: DeliveryScope) =>
    accountKey(a) === accountKey(b) && teamKey(a) === teamKey(b)
  const dir = (scope: DeliveryScope) => join(root, accountKey(scope))
  const target = (scope: DeliveryScope) => join(dir(scope), `${teamKey(scope)}.sealed`)

  function work<T>(scope: DeliveryScope, apply: () => Promise<T>) {
    const key = dir(scope)
    const running = (locks.get(key) ?? Promise.resolve()).catch(() => {}).then(apply)

    locks.set(key, running)
    void running
      .finally(() => {
        if (locks.get(key) === running) locks.delete(key)
      })
      .catch(() => {})

    return running
  }

  async function read(scope: DeliveryScope, cipher: Cipher) {
    const result = await readFile(target(scope)).then(
      (bytes) => ({ status: 'ok' as const, bytes }),
      (error: NodeJS.ErrnoException) => ({
        status: error.code === 'ENOENT' ? ('missing' as const) : ('failed' as const),
      }),
    )

    if (result.status !== 'ok') {
      if (result.status === 'missing') return []
      throw new Error('Offline delivery could not be read')
    }
    try {
      const rows = JSON.parse(cipher.decryptString(result.bytes)) as DeliveryDraft[]

      if (
        !Array.isArray(rows) ||
        rows.length > 20 ||
        !rows.every((draft) => matches(draft.scope, scope))
      )
        throw new Error('Invalid draft scope')

      return rows.map(safeDraft)
    } catch {
      throw new Error('Offline delivery could not be read')
    }
  }

  async function write(scope: DeliveryScope, rows: DeliveryDraft[], cipher: Cipher) {
    const path = target(scope)

    if (!rows.length) {
      await rm(path, { force: true })

      return
    }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const scratch = `${path}.${randomUUID()}`

    try {
      await writeFile(scratch, cipher.encryptString(JSON.stringify(rows)), {
        mode: 0o600,
        flag: 'wx',
      })
      await rename(scratch, path)
    } finally {
      await rm(scratch, { force: true })
    }
  }

  return {
    list: (scope) =>
      work(scope, async () => {
        const cipher = getCipher()

        return cipher ? await read(scope, cipher) : []
      }),
    create: (scope, row) =>
      work(scope, async () => {
        const cipher = getCipher()

        if (!cipher || !matches(scope, row.scope)) return false
        const rows = await read(scope, cipher)

        if (rows.length >= 20 || rows.some(({ id }) => id === row.id)) return false
        await write(scope, [...rows, safeDraft(row)], cipher)

        return true
      }),
    replace: (scope, row, revision) =>
      work(scope, async () => {
        const cipher = getCipher()

        if (!cipher || !matches(scope, row.scope)) return false
        const rows = await read(scope, cipher)

        if (!rows.some(({ id, revision: stored }) => id === row.id && revision === stored))
          return false
        await write(
          scope,
          rows.map((stored) => (stored.id === row.id ? safeDraft(row) : stored)),
          cipher,
        )

        return true
      }),
    remove: (scope, id, revision) =>
      work(scope, async () => {
        const cipher = getCipher()

        if (!cipher) return false
        const rows = await read(scope, cipher)

        if (!rows.some((row) => row.id === id && row.revision === revision)) return false
        await write(
          scope,
          rows.filter((row) => row.id !== id),
          cipher,
        )

        return true
      }),
    erase: (scope, reason) =>
      work(scope, async () => {
        if (reason === 'sign_out') await rm(dir(scope), { recursive: true, force: true })
        else await rm(target(scope), { force: true })
      }),
  }
}
