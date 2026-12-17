import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'

import { PERSONAL_NOTES_PAGE } from '../personal-notes/contract.ts'
import { PERSONAL_PEOPLE_PAGE } from '../personal-people/contract.ts'
import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract.ts'

import type { AreasReply, AreasRequest } from '../../../../../packages/personal-areas/src/areas.ts'

export type AreaKey = 'tasks' | 'people' | 'notes' | 'agenda'
export const AREA_KEYS: readonly AreaKey[] = ['tasks', 'people', 'notes', 'agenda']

/** The page each area opens, so a hidden area also closes its address. */
export const AREA_OF_PAGE: Readonly<Record<string, AreaKey>> = {
  [PERSONAL_TASKS_PAGE]: 'tasks',
  [PERSONAL_PEOPLE_PAGE]: 'people',
  [PERSONAL_NOTES_PAGE]: 'notes',
  'team.schedule': 'agenda',
}

/** One call to the person's server; absent when the window has no bridge. */
export type AreasSend = (request: AreasRequest) => Promise<AreasReply>

const CHANGED = 'mexerica-areas-changed'
const storageKey = (userId: string) => `mexerica.areas.hidden.${userId}`
const pendingKey = (userId: string) => `mexerica.areas.pending.${userId}`

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const local = (): Store | undefined => globalThis.localStorage

/** Keys the server keeps that this app does not know yet; they are sent back untouched. */
const unknownOnServer = new Map<string, string[]>()
const syncing = new Map<string, Promise<void>>()

function bridge(userId: string): AreasSend | undefined {
  const api = (globalThis as { window?: Window }).window?.api
  const server = api?.apiUrlSync?.() ?? ''

  if (!userId || !server || !api?.mexericaAreas) return undefined

  return (request) => api.mexericaAreas({ userId, server }, request)
}

function read(userId: string, storage = local()): string {
  if (!userId || !storage) return '[]'
  try {
    const value: unknown = JSON.parse(storage.getItem(storageKey(userId)) ?? '[]')

    return JSON.stringify(
      Array.isArray(value) ? AREA_KEYS.filter((key) => value.includes(key)) : [],
    )
  } catch {
    return '[]'
  }
}

function keep(userId: string, hidden: Iterable<string>, storage: Store) {
  const known = AREA_KEYS.filter((key) => [...hidden].includes(key))

  if (known.length) storage.setItem(storageKey(userId), JSON.stringify(known))
  else storage.removeItem(storageKey(userId))
  globalThis.dispatchEvent?.(new Event(CHANGED))
}

/** The areas this person turned off. Every area is on until they turn one off. */
export function hiddenAreas(userId: string, storage = local()): ReadonlySet<AreaKey> {
  return new Set(JSON.parse(read(userId, storage)) as AreaKey[])
}

async function save(userId: string, storage: Store, send: AreasSend) {
  const hidden = [...hiddenAreas(userId, storage), ...(unknownOnServer.get(userId) ?? [])]

  storage.setItem(pendingKey(userId), '1')
  const reply = await send({ kind: 'put', hidden }).catch((): AreasReply => ({
    ok: false,
    status: 0,
  }))

  if (reply.ok)
    unknownOnServer.set(
      userId,
      reply.hidden.filter((key) => !isArea(key)),
    )
  if (reply.ok || reply.status === 404) storage.removeItem(pendingKey(userId))
}

const isArea = (key: string): key is AreaKey => (AREA_KEYS as readonly string[]).includes(key)

/**
 * Turning an area off only hides it; nothing it holds is deleted. The choice shows at once
 * and is saved on the person's server; an older server without the switch keeps it here only.
 */
export async function setAreaHidden(
  userId: string,
  area: AreaKey,
  hidden: boolean,
  storage = local(),
  send = bridge(userId),
) {
  if (!userId || !storage) return
  const next = new Set(hiddenAreas(userId, storage))

  if (hidden) next.add(area)
  else next.delete(area)
  keep(userId, next, storage)
  if (send) await save(userId, storage, send)
}

/**
 * Brings this computer in line with the server, which holds the person's choice. A change
 * that did not reach it yet is sent first; no answer keeps what is here.
 */
export function syncAreas(userId: string, storage = local(), send = bridge(userId)) {
  if (!userId || !storage || !send) return Promise.resolve()
  const running = syncing.get(userId)

  if (running) return running
  const run = (async () => {
    if (storage.getItem(pendingKey(userId))) return save(userId, storage, send)
    const reply = await send({ kind: 'get' })

    if (!reply.ok) return
    unknownOnServer.set(
      userId,
      reply.hidden.filter((key) => !isArea(key)),
    )
    keep(userId, reply.hidden, storage)
  })()
    .catch(() => {})
    .finally(() => syncing.delete(userId))

  syncing.set(userId, run)

  return run
}

export function useHiddenAreas(userId: string): ReadonlySet<AreaKey> {
  const subscribe = useCallback((notify: () => void) => {
    globalThis.addEventListener?.(CHANGED, notify)
    globalThis.addEventListener?.('storage', notify)

    return () => {
      globalThis.removeEventListener?.(CHANGED, notify)
      globalThis.removeEventListener?.('storage', notify)
    }
  }, [])
  const snapshot = useSyncExternalStore(subscribe, () => read(userId))

  useEffect(() => void syncAreas(userId), [userId])

  return useMemo(() => new Set(JSON.parse(snapshot) as AreaKey[]), [snapshot])
}
