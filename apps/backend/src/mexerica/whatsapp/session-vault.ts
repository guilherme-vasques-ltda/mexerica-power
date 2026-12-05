import { openSessionValue, sealSessionValue } from './session-crypto'

import type { SealedValue, SessionSealKeys } from './session-crypto'

/** Where the bridge keeps a WhatsApp number's session: sealed values by account and key name. */
export type SessionVault = {
  read(account: string, keys: string[]): Promise<Record<string, string | null>>
  write(account: string, values: Record<string, string | null>): Promise<void>
  clear(account: string): Promise<void>
}

/** The raw sealed rows; the Mongo ones are in `session-rows.ts`, tests use the in-memory ones. */
export type SealedRows = {
  find(account: string, keys: string[]): Promise<{ key: string; value: SealedValue }[]>
  put(account: string, key: string, value: SealedValue): Promise<void>
  remove(account: string, keys: string[]): Promise<void>
  removeAll(account: string): Promise<void>
}

const context = (account: string, key: string) => `mexerica-whatsapp\n${account}\n${key}`

export function sealedSessionVault(rows: SealedRows, keys: () => SessionSealKeys): SessionVault {
  return {
    async read(account, names) {
      const sealKeys = keys()
      const found = await rows.find(account, names)
      const values: Record<string, string | null> = Object.fromEntries(
        names.map((name) => [name, null]),
      )

      for (const row of found) {
        const opened = openSessionValue(sealKeys, context(account, row.key), row.value)

        values[row.key] = opened.plaintext
        if (opened.stale) {
          await rows.put(
            account,
            row.key,
            sealSessionValue(sealKeys, context(account, row.key), opened.plaintext),
          )
        }
      }

      return values
    },
    async write(account, values) {
      const sealKeys = keys()
      const removed: string[] = []

      for (const [key, value] of Object.entries(values)) {
        if (value === null) removed.push(key)
        else await rows.put(account, key, sealSessionValue(sealKeys, context(account, key), value))
      }
      if (removed.length) await rows.remove(account, removed)
    },
    clear: (account) => rows.removeAll(account),
  }
}

export function memorySealedRows(): SealedRows & { rows: Map<string, SealedValue> } {
  const rows = new Map<string, SealedValue>()
  const id = (account: string, key: string) => `${account}\u0000${key}`

  return {
    rows,
    async find(account, keys) {
      return keys.flatMap((key) => {
        const value = rows.get(id(account, key))

        return value ? [{ key, value }] : []
      })
    },
    async put(account, key, value) {
      rows.set(id(account, key), value)
    },
    async remove(account, keys) {
      for (const key of keys) rows.delete(id(account, key))
    },
    async removeAll(account) {
      for (const key of rows.keys()) if (key.startsWith(`${account}\u0000`)) rows.delete(key)
    },
  }
}
