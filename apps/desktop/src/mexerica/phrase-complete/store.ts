// The person's phrases, kept per account in this computer's own storage and nowhere else (MEP-1772).
import { useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

import { forget, learn, learnable, NO_PHRASES } from './phrases.ts'

import type { Phrase, Phrases } from './phrases.ts'

export const PHRASES_KEY = 'mexerica.phrases.v1'
const OFF = 'mexerica.phrases.off.'
const listeners = new Set<() => void>()
let read: { raw: string | null; accounts: Map<string, Phrases> } = {
  raw: null,
  accounts: new Map(),
}

const isPhrase = (one: unknown): one is Phrase => {
  const { text, uses, at } = (one ?? {}) as Partial<Phrase>

  // What was kept by an older rule is checked by today's.
  return (
    typeof text === 'string' &&
    learnable(text) === text &&
    Number.isFinite(uses) &&
    Number.isFinite(at)
  )
}

function parse(raw: string | null): Map<string, Phrases> {
  try {
    const value = JSON.parse(raw ?? '{}') as Record<string, Partial<Phrases> | null> | null

    return new Map(
      Object.entries(value ?? {}).map(([account, one]) => [
        account,
        {
          known: Array.isArray(one?.known) ? one.known.filter(isPhrase) : [],
          once: Array.isArray(one?.once) ? one.once.filter(Number.isInteger) : [],
        },
      ]),
    )
  } catch {
    return new Map()
  }
}

/** Read again on each use: another window may have learned or erased. */
function accounts() {
  const raw = readLocalStorage(PHRASES_KEY)

  if (raw !== read.raw) read = { raw, accounts: parse(raw) }

  return read.accounts
}

function write(account: string, phrases: Phrases) {
  const all = new Map(accounts())

  if (phrases.known.length + phrases.once.length > 0) all.set(account, phrases)
  else all.delete(account)
  writeLocalStorage(PHRASES_KEY, JSON.stringify(Object.fromEntries(all)))
  for (const listener of listeners) listener()
}

export const phrasesOn = (account: string | undefined) =>
  Boolean(account) && readLocalStorage(OFF + account!) !== '1'

export function setPhrasesOn(account: string, on: boolean) {
  writeLocalStorage(OFF + account, on ? '0' : '1')
  for (const listener of listeners) listener()
}

/** What may finish the draft: nothing while it is off. */
export const knownPhrases = (account: string | undefined): readonly Phrase[] =>
  account && phrasesOn(account) ? (accounts().get(account)?.known ?? []) : []

export function learnPhrase(account: string | undefined, text: string) {
  if (!account || !phrasesOn(account)) return
  const before = accounts().get(account) ?? NO_PHRASES
  const after = learn(before, text, Date.now())

  if (after !== before) write(account, after)
}

export const forgetPhrase = (account: string, text: string) =>
  write(account, forget(accounts().get(account) ?? NO_PHRASES, text))

export const forgetAllPhrases = (account: string) => write(account, NO_PHRASES)

/** Signing out leaves none on the computer. */
export function clearPhrases() {
  writeLocalStorage(PHRASES_KEY, '{}')
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith('mexerica.phrases.')) listener()
  }

  listeners.add(listener)
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function usePhrases(account: string | undefined) {
  const known = useSyncExternalStore(subscribe, () => accounts().get(account ?? '')?.known)
  const on = useSyncExternalStore(subscribe, () => phrasesOn(account))

  return { on, known: known ?? NO_PHRASES.known }
}
