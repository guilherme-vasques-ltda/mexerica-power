import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'

import { PERSONAL_NOTES_PAGE } from '../personal-notes/contract.ts'
import { PERSONAL_PEOPLE_PAGE } from '../personal-people/contract.ts'
import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract.ts'

import type { AreasReply, AreasRequest } from '../../../../../packages/personal-areas/src/areas.ts'

/** `autosave` is no page: off, Berga and the Bots save in Notes and People only when asked. */
export type AreaKey = 'tasks' | 'people' | 'notes' | 'agenda' | 'autosave'
export const AREA_KEYS: readonly AreaKey[] = ['tasks', 'people', 'notes', 'agenda', 'autosave']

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

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Where a choice lives: one person on one server; tests pass their own. */
export type AreasPlace = { storage?: Store; server?: string; send?: AreasSend }

function currentServer() {
  return (globalThis as { window?: Window }).window?.api?.apiUrlSync?.() ?? ''
}

function bridge(userId: string, server: string): AreasSend | undefined {
  const api = (globalThis as { window?: Window }).window?.api

  if (!userId || !server || !api?.mexericaAreas) return undefined

  return (request) => api.mexericaAreas({ userId, server }, request)
}

function place(userId: string, given: AreasPlace = {}) {
  const server = given.server ?? currentServer()
  const owner = `${encodeURIComponent(server)}.${userId}`

  return {
    owner,
    storage: 'storage' in given ? given.storage : globalThis.localStorage,
    send: 'send' in given ? given.send : bridge(userId, server),
    hiddenKey: `mexerica.areas.hidden.${owner}`,
    pendingKey: `mexerica.areas.pending.${owner}`,
  }
}

type Place = ReturnType<typeof place>

/** Keys the server keeps that this app does not know yet; they are sent back untouched. */
const unknownOnServer = new Map<string, string[]>()
const syncing = new Map<string, Promise<void>>()
const isArea = (key: string): key is AreaKey => (AREA_KEYS as readonly string[]).includes(key)

function read(userId: string, at: Place): string {
  if (!userId || !at.storage) return '[]'
  try {
    const value: unknown = JSON.parse(at.storage.getItem(at.hiddenKey) ?? '[]')

    return JSON.stringify(
      Array.isArray(value) ? AREA_KEYS.filter((key) => value.includes(key)) : [],
    )
  } catch {
    return '[]'
  }
}

function keep(at: Place, storage: Store, hidden: Iterable<string>) {
  const known = AREA_KEYS.filter((key) => [...hidden].includes(key))

  if (known.length) storage.setItem(at.hiddenKey, JSON.stringify(known))
  else storage.removeItem(at.hiddenKey)
  globalThis.dispatchEvent?.(new Event(CHANGED))
}

/** The areas this person turned off on this server. Every area is on until they turn one off. */
export function hiddenAreas(userId: string, given?: AreasPlace): ReadonlySet<AreaKey> {
  return new Set(JSON.parse(read(userId, place(userId, given))) as AreaKey[])
}

async function save(userId: string, at: Place, storage: Store, send: AreasSend) {
  const hidden = [
    ...(JSON.parse(read(userId, at)) as AreaKey[]),
    ...(unknownOnServer.get(at.owner) ?? []),
  ]

  storage.setItem(at.pendingKey, '1')
  const reply = await send({ kind: 'put', hidden }).catch((): AreasReply => ({
    ok: false,
    status: 0,
  }))

  if (reply.ok)
    unknownOnServer.set(
      at.owner,
      reply.hidden.filter((key) => !isArea(key)),
    )
  if (reply.ok || reply.status === 404) storage.removeItem(at.pendingKey)
}

/**
 * Turning an area off only hides it; nothing it holds is deleted. The choice shows at once
 * and is saved on the person's server; an older server without the switch keeps it here only.
 */
export async function setAreaHidden(
  userId: string,
  area: AreaKey,
  hidden: boolean,
  given?: AreasPlace,
) {
  const at = place(userId, given)
  const { storage, send } = at

  if (!userId || !storage) return
  const next = new Set(JSON.parse(read(userId, at)) as AreaKey[])

  if (hidden) next.add(area)
  else next.delete(area)
  keep(at, storage, next)
  if (send) await save(userId, at, storage, send)
}

/**
 * Brings this computer in line with the server, which holds the person's choice. A change
 * that did not reach it yet is sent first; no answer keeps what is here.
 */
export function syncAreas(userId: string, given?: AreasPlace) {
  const at = place(userId, given)
  const { storage, send } = at

  if (!userId || !storage || !send) return Promise.resolve()
  const running = syncing.get(at.owner)

  if (running) return running
  const run = (async () => {
    if (storage.getItem(at.pendingKey)) return save(userId, at, storage, send)
    const reply = await send({ kind: 'get' })

    if (!reply.ok) return
    unknownOnServer.set(
      at.owner,
      reply.hidden.filter((key) => !isArea(key)),
    )
    keep(at, storage, reply.hidden)
  })()
    .catch(() => {})
    .finally(() => syncing.delete(at.owner))

  syncing.set(at.owner, run)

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
  const server = currentServer()
  const snapshot = useSyncExternalStore(subscribe, () => read(userId, place(userId, { server })))

  useEffect(() => void syncAreas(userId, { server }), [userId, server])

  return useMemo(() => new Set(JSON.parse(snapshot) as AreaKey[]), [snapshot])
}
