import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import type { KeyStore } from '../compatible-connection.ts'

// Windows accepts 2,560 bytes per credential. The password API stores UTF-16.
const limit = 1280
const prefix = 'engine-parts-v1:'
const invalid = () => new Error('The saved engine connection is unavailable.')

function parts(account: string, value: string | null) {
  if (!value?.startsWith(prefix)) return
  const match = /^([a-f0-9]{64}):([a-f0-9]{24}):([a-f0-9]{32}):([1-9]\d{0,3})$/u.exec(
    value.slice(prefix.length),
  )

  if (!match || Number(match[4]) > 1024) return
  const [, key, iv, tag, count] = match
  const names = Array.from({ length: Number(count) }, (_, i) => `${account}.${iv}.${String(i)}`)

  return {
    key: Buffer.from(key, 'hex'),
    iv: Buffer.from(iv, 'hex'),
    tag: Buffer.from(tag, 'hex'),
    names,
  }
}

// Only the root credential can open its parts. Commit it last and revoke it first.
// EngineHost and the catalog already serialize changes to each account.
export function engineKeyStore(store: KeyStore, platform = process.platform): KeyStore {
  if (platform !== 'win32') return store

  async function discard(names: string[] = []) {
    for (const name of names) await store.delete(name).catch(() => undefined)
  }

  return {
    async get(account) {
      const value = await store.get(account)
      const entry = parts(account, value)

      if (!entry && value?.startsWith(prefix)) throw invalid()
      if (!entry) return value
      const cipher = createDecipheriv('aes-256-gcm', entry.key, entry.iv)

      cipher.setAAD(Buffer.from(account))
      cipher.setAuthTag(entry.tag)
      const bytes = []

      for (const name of entry.names) {
        const part = await store.get(name)

        if (!part || part.length > limit) throw invalid()
        bytes.push(cipher.update(Buffer.from(part, 'base64')))
      }
      bytes.push(cipher.final())

      return Buffer.concat(bytes).toString('utf8')
    },
    async set(account, value) {
      const previous = parts(account, await store.get(account))

      if (value.length <= limit) {
        await store.set(account, value)
      } else {
        const key = randomBytes(32)
        const iv = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm', key, iv)

        cipher.setAAD(Buffer.from(account))
        const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]).toString(
          'base64',
        )
        const header =
          prefix +
          [
            key.toString('hex'),
            iv.toString('hex'),
            cipher.getAuthTag().toString('hex'),
            Math.ceil(data.length / limit),
          ].join(':')
        const entry = parts(account, header)

        if (!entry) throw invalid()
        const written = []

        try {
          for (const [i, name] of entry.names.entries()) {
            await store.set(name, data.slice(i * limit, (i + 1) * limit))
            written.push(name)
          }
          await store.set(account, header)
        } catch {
          await discard(written)
          throw invalid()
        }
      }
      await discard(previous?.names)
    },
    async delete(account) {
      const previous = parts(account, await store.get(account))

      await store.delete(account)
      await discard(previous?.names)
    },
  }
}
