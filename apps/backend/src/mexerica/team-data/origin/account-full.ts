// The erasers a server adds for a deleted account when MEXERICA_ACCOUNT_FULL_ERASURE is `erase`.
import { accountChats } from './account-chats'
import { accountComputers } from './account-computers'
import { accountCredentials } from './account-credentials'
import { accountFiles } from './account-files'
import { accountRecords } from './account-records'
import { accountRows } from './account-rows'
import { UNFOUND_ACCOUNT_ROWS } from './pending-rows'

import type { Domain } from './types'

export const FULL_ACCOUNT_DOMAINS: Domain[] = [
  accountComputers,
  accountCredentials,
  accountRows,
  accountChats,
  accountRecords,
  accountFiles,
]

/**
 * A conversation other people go on using keeps the id of the account that made it, which by then
 * leads to no one. What the catalog says goes by its own TTL holds nothing either.
 */
const covered = new Set([
  ...FULL_ACCOUNT_DOMAINS.flatMap((domain) => domain.collections),
  ...Object.keys(UNFOUND_ACCOUNT_ROWS),
])

/** What an account still waits for once these erasers run. */
export const stillPending = (pending: string[]) => pending.filter((name) => !covered.has(name))
