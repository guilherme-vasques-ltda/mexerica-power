// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import {
  RETURN_REMINDER_AWAY_MS,
  RETURN_REMINDER_LIMIT,
} from '../../../shared/mexerica/return-reminder.ts'

import type { ReturnReminder } from '../../../shared/mexerica/return-reminder.ts'

type Address = readonly [account: string, teamId: string, sessionId: string]
type Entry = [Address, ReturnReminder]

export function reminderStore(path: string, now = Date.now) {
  const blocked = new Set<string>()
  const temp = `${path}.new`

  const read = (): Entry[] => {
    let raw: string

    try {
      raw = readFileSync(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    try {
      const entries = JSON.parse(raw) as Entry[]

      if (
        Array.isArray(entries) &&
        entries.every(
          (entry) =>
            Array.isArray(entry) &&
            Array.isArray(entry[0]) &&
            entry[0].length === 3 &&
            entry[0].every((part) => typeof part === 'string') &&
            typeof entry[1]?.text === 'string' &&
            typeof entry[1]?.id === 'string' &&
            Number.isFinite(entry[1]?.createdAt),
        )
      )
        return entries
    } catch {
      // A damaged file cannot be attributed to a signed-in account.
    }
    rmSync(path, { force: true })

    return []
  }

  function write(entries: Entry[]) {
    if (!entries.length) {
      rmSync(path, { force: true })

      return
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    try {
      writeFileSync(temp, JSON.stringify(entries), { mode: 0o600 })
      renameSync(temp, path)
    } finally {
      rmSync(temp, { force: true })
    }
  }

  function change<T>(
    address: Address,
    edit: (note: ReturnReminder | null) => [ReturnReminder | null, T],
  ): T {
    const key = JSON.stringify(address)
    const entries = read()
    const i = entries.findIndex(([other]) => JSON.stringify(other) === key)
    const before = entries[i]?.[1] ?? null
    const [after, result] = edit(before)

    if (after !== before) {
      if (i >= 0) entries.splice(i, 1)
      if (after) entries.push([address, after])
      write(entries)
    }

    return result
  }

  function forget(matches: (address: Address) => boolean) {
    const entries = read()
    const kept = entries.filter(([address]) => !matches(address))

    if (kept.length !== entries.length) write(kept)
  }

  return {
    read: (address: Address) => change(address, (note) => [note, note]),
    conversations: (account: string, teamId: string) =>
      read().flatMap(([[owner, team, sessionId]]) =>
        owner === account && team === teamId ? [sessionId] : [],
      ),
    save: (address: Address, text: string, expected: string | null) =>
      change(address, (note) => {
        const content = text.trim()

        if (
          blocked.has(JSON.stringify([address[0], address[2]])) ||
          (note?.id ?? null) !== expected ||
          !content ||
          content.length > RETURN_REMINDER_LIMIT
        )
          return [note, false]

        return [{ id: randomUUID(), text: content, createdAt: now() }, true]
      }),
    remove: (address: Address, expected: string) =>
      change(address, (note) => (note?.id === expected ? [null, true] : [note, false])),
    leave: (address: Address) =>
      change(address, (note) => [note ? { ...note, leftAt: now() } : null, null]),
    take: (address: Address) =>
      change(address, (note) => {
        const at = note?.leftAt

        return note && at !== undefined && now() - at >= RETURN_REMINDER_AWAY_MS
          ? [null, note]
          : [note, null]
      }),
    forgetAccounts: (keep: ReadonlySet<string>) => {
      rmSync(temp, { force: true })
      forget(([account]) => !keep.has(account))
    },
    forgetConversation: (account: string, sessionId: string, teamId?: string) => {
      blocked.add(JSON.stringify([account, sessionId]))
      forget(
        ([key, team, session]) =>
          key === account && session === sessionId && (!teamId || teamId === team),
      )
    },
  }
}
