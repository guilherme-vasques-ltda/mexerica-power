// Whether each server said it takes a message once and resumes files (MEP-725). Kept on disk: with
// no connection there is nobody to ask, and that is exactly when the app needs to know.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import type { AccountContext } from '../auth-session.ts'

type Account = Pick<AccountContext, 'api' | 'userId'>

let file: (() => string) | undefined

export function keepAnnouncedIn(path: () => string) {
  file = path
}

const keyOf = ({ api, userId }: Account) =>
  createHash('sha256')
    .update(JSON.stringify([api, userId]))
    .digest('hex')

function read(): string[] {
  try {
    const saved: unknown = JSON.parse(readFileSync(file!(), 'utf8'))

    return Array.isArray(saved) ? saved.filter((key) => typeof key === 'string') : []
  } catch {
    return []
  }
}

export const offlineSendAnnounced = (account: Account) => read().includes(keyOf(account))

export function rememberOfflineSend(account: Account, announced: boolean) {
  if (!file || offlineSendAnnounced(account) === announced) return
  const key = keyOf(account)
  const others = read().filter((known) => known !== key)

  try {
    mkdirSync(dirname(file()), { recursive: true, mode: 0o700 })
    writeFileSync(file(), JSON.stringify(announced ? [...others, key] : others), { mode: 0o600 })
  } catch {
    // Only the next start without a connection misses it.
  }
}
