import { openSessionValue, sealSessionValue } from './session-crypto'

import type { SealedValue, SessionSealKeys } from './session-crypto'

/**
 * Where the bridge keeps a WhatsApp number's session: sealed values by account and key name.
 * Every write and clear carries a sequence number from its writer; an older write never
 * replaces a newer one, and nothing older than a clear survives it, whatever order the database
 * sees them in (a write from a connection that was replaced can land late). A read skips rows
 * older than the account's clear mark, so a late write is never served, even before it is undone.
 */
export type SessionVault = {
  read(account: string, keys: string[]): Promise<Record<string, string | null>>
  write(account: string, values: Record<string, string | null>, seq: number): Promise<void>
  clear(account: string, seq?: number): Promise<void>
}

export type SealedRow = { key: string; value: SealedValue | null; seq: number }

/** The raw sealed rows; the Mongo ones are in `session-rows.ts`, tests use the in-memory ones. */
export type SealedRows = {
  find(account: string, keys: string[]): Promise<SealedRow[]>
  /** Writes when the stored row is older (a null value deletes); a newer row wins. */
  put(account: string, key: string, value: SealedValue | null, seq: number): Promise<void>
  /** Replaces the value of exactly this row (re-sealing with a new key). */
  reseal(account: string, key: string, value: SealedValue, seq: number): Promise<void>
  /** Removes this row when its seq is still `seq` (a write that lost to a clear). */
  drop(account: string, key: string, seq: number): Promise<void>
  /** Raises the account's clear mark and removes every row older than it. */
  clear(account: string, seq: number): Promise<void>
  clearedSeq(account: string): Promise<number>
}

/**
 * The vault account of one pairing attempt of a number. Each attempt keeps its own rows, so
 * deleting a revoked or abandoned session can never touch the next one. Attempt 0 is the number.
 */
export function sessionAccount(botId: string, generation: number): string {
  return generation > 0 ? `${botId}#${generation}` : botId
}

/** A clear mark no writer's sequence reaches: the attempt's session is gone for good. */
/**
 * The other bot whose attempt spells the same account, if any: `a#2` is attempt 2 of `a` and
 * attempt 0 of a bot named `a#2` (kept from before such ids were refused).
 */
export function accountTwin(botId: string, generation: number): string | null {
  if (generation > 0) return sessionAccount(botId, generation)

  return /^(.*)#[1-9]\d*$/.exec(botId)?.[1] ?? null
}

export const RETIRED_SEQ = Number.MAX_SAFE_INTEGER

/** Deletes one attempt's session and refuses every later write to it, whatever its sequence. */
export function retireSession(vault: SessionVault, botId: string, generation: number) {
  return vault.clear(sessionAccount(botId, generation), RETIRED_SEQ)
}

let last = 0

/** A sequence number for writers on this host: increasing, and ahead of any earlier process. */
export function sessionSeq(): number {
  last = Math.max(last + 1, Date.now() * 1000)

  return last
}

const context = (account: string, key: string) => `mexerica-whatsapp\n${account}\n${key}`

export function sealedSessionVault(rows: SealedRows, keys: () => SessionSealKeys): SessionVault {
  return {
    async read(account, names) {
      const sealKeys = keys()
      const values: Record<string, string | null> = Object.fromEntries(
        names.map((name) => [name, null]),
      )

      const [found, cleared] = await Promise.all([
        rows.find(account, names),
        rows.clearedSeq(account),
      ])

      for (const row of found) {
        if (!row.value || row.seq < cleared) continue
        const opened = openSessionValue(sealKeys, context(account, row.key), row.value)

        values[row.key] = opened.plaintext
        if (opened.stale) {
          await rows.reseal(
            account,
            row.key,
            sealSessionValue(sealKeys, context(account, row.key), opened.plaintext),
            row.seq,
          )
        }
      }

      return values
    },
    async write(account, values, seq) {
      const sealKeys = keys()

      if (seq >= RETIRED_SEQ || (await rows.clearedSeq(account)) > seq) return

      for (const [key, value] of Object.entries(values)) {
        const sealed =
          value === null ? null : sealSessionValue(sealKeys, context(account, key), value)

        await rows.put(account, key, sealed, seq)
        if ((await rows.clearedSeq(account)) > seq) await rows.drop(account, key, seq)
      }
    },
    clear: (account, seq = sessionSeq()) => rows.clear(account, seq),
  }
}

export function memorySealedRows(): SealedRows & {
  rows: Map<string, { value: SealedValue | null; seq: number }>
} {
  const rows = new Map<string, { value: SealedValue | null; seq: number }>()
  const clears = new Map<string, number>()
  const id = (account: string, key: string) => `${account}\u0000${key}`

  return {
    rows,
    async find(account, keys) {
      return keys.flatMap((key) => {
        const row = rows.get(id(account, key))

        return row ? [{ key, ...row }] : []
      })
    },
    async put(account, key, value, seq) {
      const existing = rows.get(id(account, key))

      if (!existing || existing.seq < seq) rows.set(id(account, key), { value, seq })
    },
    async reseal(account, key, value, seq) {
      if (rows.get(id(account, key))?.seq === seq) rows.set(id(account, key), { value, seq })
    },
    async drop(account, key, seq) {
      if (rows.get(id(account, key))?.seq === seq) rows.delete(id(account, key))
    },
    async clear(account, seq) {
      clears.set(account, Math.max(clears.get(account) ?? 0, seq))
      for (const [key, row] of rows) {
        if (key.startsWith(`${account}\u0000`) && row.seq < seq) rows.delete(key)
      }
    },
    clearedSeq: async (account) => clears.get(account) ?? 0,
  }
}
