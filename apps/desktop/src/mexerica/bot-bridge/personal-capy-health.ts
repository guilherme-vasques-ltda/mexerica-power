import { hashKey } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { queryKeys } from '../../lib/query/keys'

import { capyReason } from './personal-capy-failure'

import type { Reason } from './personal-capy-failure'
import type { ReadOp, Scope } from './personal-capy-queries'

export const root = (scope: Scope | null) =>
  [
    ...queryKeys.team(scope?.teamId ?? ''),
    'personal-capy',
    scope?.userId,
    scope?.epoch,
    scope?.connectionVersion,
  ] as const

/** `failed` also covers a failure whose reason is not known. */
export type CapyHealth = { lastSuccessAt?: number; failure?: Reason; failed?: boolean }

const unread: CapyHealth = {}
const reads = new Map<string, CapyHealth>()
const listeners = new Set<() => void>()
// One connection at a time: another account, team or connection starts from nothing.
let owner = ''
let revision: string | undefined
let refused = false
// Attempts are numbered so a late answer never speaks over a newer one.
let attempts = 0
let judged = 0
const newest = new Map<string, number>()
// These answer without proving that Capy still takes the key.
const local = ['capabilities', 'capy-tree']

const changed = () => listeners.forEach((listener) => listener())

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function trackCapyRead(scope: Scope, op: ReadOp) {
  const connection = hashKey(root(scope))
  const id = hashKey([op])

  if (connection !== owner) {
    owner = connection
    revision = undefined
    refused = false
    reads.clear()
    newest.clear()
    changed()
  }
  const attempt = ++attempts

  newest.set(id, attempt)
  const superseded = () => owner !== connection || newest.get(id) !== attempt
  // Whether Capy takes the key is one answer for all reads: the latest attempt to tell decides.
  const judge = (refusal: boolean) => {
    if (attempt < judged) return
    judged = attempt
    refused = refusal
  }

  return {
    succeeded(data: unknown) {
      if (superseded()) return
      const answer = data as { connected?: boolean; revision?: string }

      // Another window replaced or removed the connection: nothing read before still counts.
      if (answer.connected === false || (answer.revision && revision !== answer.revision)) {
        if (revision) reads.clear()
        revision = answer.revision
      }
      if (answer.connected === false || !local.includes(op.kind)) judge(false)
      reads.set(id, { lastSuccessAt: Date.now() })
      changed()
    },
    failed(error: unknown) {
      if (superseded()) return
      const failure = capyReason(error)
      const { lastSuccessAt } = reads.get(id) ?? unread

      if (failure === 'key_refused') judge(true)
      // Capy knew the key to answer that the profile has no access.
      if (failure === 'no_access') judge(false)
      if (failure === 'connection_changed') {
        judge(false)
        reads.clear()
      }
      reads.set(id, {
        failed: true,
        failure,
        ...(failure === 'connection_changed' ? {} : { lastSuccessAt }),
      })
      changed()
    },
  }
}

export function useCapyHealth(scope: Scope | null, op: ReadOp): CapyHealth {
  return useSyncExternalStore(subscribe, () =>
    hashKey(root(scope)) === owner ? (reads.get(hashKey([op])) ?? unread) : unread,
  )
}

/** Stays true from a refused key until a read succeeds or the connection changes. */
export function useCapyRefused(scope: Scope | null) {
  return useSyncExternalStore(subscribe, () => hashKey(root(scope)) === owner && refused)
}
