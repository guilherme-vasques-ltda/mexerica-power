import { ipcMain } from 'electron'

import { stillCurrent } from '../../account-request.ts'
import { normalizedApi } from '../../auth/accounts.ts'
import { listAccountConfigs } from '../../auth/config.ts'
import { authSession } from '../../auth-session.ts'

import { markOpened } from './keep.ts'
import { listedRows } from './record.ts'
import { files, keptAccount, ownerOf, store } from './session.ts'

import type { KeptRecord } from './record.ts'
import type { SignedIn } from '../../account-request.ts'

/** Erases what is of an account no longer signed in on this computer. */
export async function forgetLeftChats() {
  try {
    const accounts = await listAccountConfigs()

    await files().eraseExcept(
      accounts.flatMap(({ api, userInfo }) =>
        userInfo ? [{ hub: normalizedApi(api), userId: userInfo.id }] : [],
      ),
    )
  } catch {
    // Nothing to erase it with now: the next opening tries again.
  }
}

/** For a request that may leave an account, whichever way it ends. */
export const thenForgetLeft = <T>(request: Promise<T>): Promise<T> =>
  request.finally(forgetLeftChats)

authSession.subscribe(() => void forgetLeftChats())

async function readKept(): Promise<{ account: SignedIn; record: KeptRecord } | null> {
  const account = await keptAccount()

  if (!account) return null
  const record = await store()!.read(ownerOf(account))

  stillCurrent(account)

  return { account, record }
}

ipcMain.on('mexerica:chatOpened', (_event, _teamId: string, sessionId: string) => {
  void keptAccount().then((account) => account && markOpened(account, sessionId))
})

export const keptChatsChannels = {
  'mexerica:keptChats': async (_e: unknown, teamId: string) => {
    const kept = await readKept().catch(() => null)
    const rows = kept ? listedRows(kept.record, teamId, Date.now()) : []

    return [...new Map(rows.map((row) => [row.sessionId, row])).values()].sort(
      (a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt),
    )
  },
  'mexerica:keptChat': async (_e: unknown, teamId: string, sessionId: string) => {
    const kept = await readKept().catch(() => null)
    const chat = kept?.record.chats.find(
      (item) => item.sessionId === sessionId && item.teamId === teamId,
    )

    return chat?.messages ?? null
  },
}
