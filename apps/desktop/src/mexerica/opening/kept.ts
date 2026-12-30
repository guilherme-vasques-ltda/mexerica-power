import { accountScoped, readAccountStorage } from '../../app/accountStorage.ts'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'
import { LAST_TEAM_STORAGE_KEY } from '../../app/workspaceTabState.ts'

import type { AtlasTeam } from '../../types'

// What the last opening learned, so the next one shows it at once and the server confirms it
// meanwhile. Kept under the account it belongs to, and never read as another one.
const PREFIX = 'mexerica.kept.'
const CONSENT = `${PREFIX}consent`
const TEAMS = `${PREFIX}teams`
const KINDS = `${PREFIX}chat-kinds`
const MAX_KINDS = 30

const KEPT_MS = 14 * 24 * 60 * 60 * 1000

// Nothing before the account is known, nor while its backend is not.
function ownKey(key: string): string | null {
  const own = accountScoped(key)

  return own === key || own.endsWith('@unlisted') ? null : own
}

/** What the server last confirmed, unless that was too long ago or the clock went back. */
function read(key: string): unknown {
  const own = ownKey(key)

  try {
    const kept = JSON.parse((own && readLocalStorage(own)) ?? 'null') as {
      at: number
      value: unknown
    } | null
    const age = Date.now() - (kept?.at ?? NaN)

    return age >= 0 && age < KEPT_MS ? kept?.value : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  const own = ownKey(key)

  if (!own) return
  if (value === null) forget((kept) => kept === own)
  else writeLocalStorage(own, JSON.stringify({ at: Date.now(), value }))
}

function forget(which: (key: string) => boolean): [string, string][] {
  const gone: [string, string][] = []

  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX) || !which(key)) continue
      gone.push([key, localStorage.getItem(key) ?? ''])
      localStorage.removeItem(key)
    }
  } catch {
    // Blocked storage has nothing to forget.
  }

  return gone
}

/** Whether this account had nothing left to accept when the app last asked. */
export const keptConsent = (): boolean => typeof read(CONSENT) === 'string'

/** Keeps the version accepted; null once the server asks for another. */
export const keepConsent = (version: string | null) => write(CONSENT, version)

/** The teams of the last listing, with only what the window needs to open. */
export function keptTeams(): AtlasTeam[] {
  const teams = read(TEAMS)

  return Array.isArray(teams) ? (teams as AtlasTeam[]) : []
}

/** Those teams with the one the app opens on first. */
export function keptTeamIds(): string[] {
  const ids = keptTeams().map(({ id }) => id)
  const last = readAccountStorage(LAST_TEAM_STORAGE_KEY)

  return last && ids.includes(last) ? [last, ...ids.filter((id) => id !== last)] : ids
}

/** Only for a listing the server just answered. */
export function keepTeams(teams: readonly AtlasTeam[]) {
  const shown = teams.map(({ id, name, avatarUrl, role, isOwner }) => ({
    id,
    name,
    avatarUrl,
    role,
    isOwner,
  }))

  write(TEAMS, shown.length ? shown : null)
}

function keptKinds(): [sessionId: string, channel: boolean][] {
  const kinds = read(KINDS)

  return Array.isArray(kinds) ? (kinds as [string, boolean][]) : []
}

/** Whether a chat opened before is a Bot's own; a chat never changes that. */
export const keptKind = (sessionId: string): boolean | undefined =>
  keptKinds().find(([id]) => id === sessionId)?.[1]

export function keepKind(sessionId: string, channel: boolean) {
  const others = keptKinds().filter(([id]) => id !== sessionId)

  write(KINDS, [[sessionId, channel], ...others].slice(0, MAX_KINDS))
}

/** The server refused the chat: the next opening asks about it as about one never seen. */
export function forgetKind(sessionId: string) {
  const others = keptKinds().filter(([id]) => id !== sessionId)

  write(KINDS, others.length ? others : null)
}

/** Signing out leaves nothing kept. Returns how to put it back if the sign-out fails. */
export function forgetKept(everyAccount: boolean): () => void {
  const own = accountScoped('')
  const gone = forget((key) => everyAccount || (own !== '' && key.endsWith(own)))

  return () => {
    for (const [key, value] of gone) writeLocalStorage(key, value)
  }
}

/** Forgets the accounts this computer no longer has signed in, as when a sign-in expired. */
export function keepOnlyAccounts(accounts: readonly string[]) {
  forget((key) => !accounts.some((account) => key.endsWith(`@${account}`)))
}
