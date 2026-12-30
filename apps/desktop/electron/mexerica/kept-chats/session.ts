import { join } from 'node:path'

import { app, safeStorage } from 'electron'

import { signedIn, stillCurrent } from '../../account-request.ts'
import { callJson } from '../../agent/http.ts'
import { normalizedApi } from '../../auth/accounts.ts'

import { keptChatsStore } from './store.ts'

import type { KeptChat, KeptRecord } from './record.ts'
import type { KeptChatsStore, KeptOwner } from './store.ts'
import type { ListedConversation } from '../../../shared/mexerica/kept-chats.ts'
import type { SignedIn } from '../../account-request.ts'

export type Read = Omit<KeptChat, 'openedAt'>

export const SWITCH_MS = 10 * 60_000

let opened: KeptChatsStore | undefined

/** Every copy on this computer. Erasing one needs no password vault. */
export function files(): KeptChatsStore {
  opened ??= keptChatsStore(join(app.getPath('userData'), 'kept-chats-v1'), {
    seal: (value) => safeStorage.encryptString(value),
    open: (bytes) => safeStorage.decryptString(bytes),
  })

  return opened
}

/** Null on a computer with no password vault: there, nothing is kept. */
export function store(): KeptChatsStore | null {
  const vault =
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')

  return vault ? files() : null
}

/** What this run knows of the account in use; a new account starts from nothing. */
type Session = {
  signal: AbortSignal
  on?: { at: number; value: Promise<boolean | null> }
  /** Each listing of a team as the server last sent it, before anything is left out. */
  written: Map<
    string,
    {
      teamId: string
      kind: string
      at: number
      who: string
      rows: string
      all: ListedConversation[]
    }
  >
  read: Map<string, { row: ListedConversation; read: Read }>
  opened: Map<string, number>
  confirm: boolean
  confirmedAt: number
}

let session: Session | undefined

const newSession = (signal: AbortSignal): Session => ({
  signal,
  written: new Map(),
  read: new Map(),
  opened: new Map(),
  confirm: true,
  confirmedAt: 0,
})

export function sessionOf(account: SignedIn): Session {
  if (session?.signal === account.signal) return session
  const fresh = newSession(account.signal)

  // An answer still on its way for an account that left takes nothing from the one in use.
  if (!account.signal.aborted) session = fresh

  return fresh
}

export const ownerOf = (account: SignedIn): KeptOwner => ({
  hub: normalizedApi(account.api),
  userId: account.userId!,
})

/** Null while the server has not said. Off, what was kept is erased. */
async function askSwitch(account: SignedIn): Promise<boolean | null> {
  try {
    const features = await callJson<{ keptChats?: unknown } | null>(
      'GET',
      '/agent/bots/capabilities',
      undefined,
      5_000,
      account,
    )

    if (features?.keptChats === 2) return true
    await store()?.erase(ownerOf(account))

    return false
  } catch {
    return null
  }
}

export async function switchedOn(account: SignedIn): Promise<boolean> {
  const state = sessionOf(account)

  if (!state.on || Date.now() - state.on.at > SWITCH_MS)
    state.on = { at: Date.now(), value: askSwitch(account) }
  const asked = state.on
  const on = await asked.value

  if (on === null && state.on === asked) state.on = undefined

  return on === true
}

export const change = (account: SignedIn, edit: (record: KeptRecord) => KeptRecord | null) =>
  store()?.change(ownerOf(account), () => stillCurrent(account), edit)

/** Keeping is never in the way: a failure only means there is no copy, and says nothing of it. */
export function aside(work: () => Promise<unknown>) {
  if (!store()) return
  work().catch(() => {})
}

/** The account a request goes out as, taken before it; null where nothing is kept. */
export async function keptAccount(): Promise<SignedIn | null> {
  if (!store()) return null
  const account = await signedIn().catch(() => null)

  return account?.userId ? account : null
}
