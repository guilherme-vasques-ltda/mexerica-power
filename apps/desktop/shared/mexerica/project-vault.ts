// Which of the person's own Vault items a project may use (MEP-2945): names and ids, never a value.
// Only main turns these into paths, and the renderer's value is checked, not trusted.
import type { ProjectHttpRequest } from '../../src/mexerica/projects/http-request.ts'

export type ProjectVault = {
  /** They were in the project when this began: all their items go on as before until they choose. */
  before: boolean
  /** Others came to see a project that was theirs alone, so their items stopped. */
  opened: boolean
  /** All of the person's Vault; `added` are in the project, on or off. */
  items: { id: string; name: string; on: boolean; added: boolean }[]
  /** What the people of the project share there (MEP-3041); none from a server before it. */
  sharing: ProjectVaultSharing | null
}

export type ProjectVaultSharing = {
  /** Who sees the project now: who gets to use what is shared from here on. */
  audience: { team: boolean; people: string[]; version: string }
  items: {
    id: string
    name: string
    on: boolean
    mine: boolean
    ownerName: string
    /** They came to see the project after the owner's yes, so they cannot use it yet. */
    waiting: string[]
  }[]
  /** How many computers did not yet say that what was open is gone. */
  closing: number
}

/** One key's place in the project. `audience`: who the page said may use it. */
export type PlaceKey = {
  item: string
  to: 'own' | 'shared' | 'none'
  on: boolean
  audience?: string
}

export type VaultOperation =
  | { kind: 'projectVault'; projectId: string }
  /** All the ids turned on; an empty list is a choice too. */
  | { kind: 'chooseVault'; projectId: string; items: string[] }
  | ({ kind: 'placeVaultKey'; projectId: string } & PlaceKey)

const UUID = /^[a-f0-9-]{36}$/u

export const isVaultOperation = (op: { kind?: unknown } | null | undefined): op is VaultOperation =>
  op?.kind === 'projectVault' || op?.kind === 'chooseVault' || op?.kind === 'placeVaultKey'

export function vaultRequest(teamId: string, op: VaultOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !/^[\w.:-]{1,128}$/u.test(teamId)) throw new Error('Invalid id')
  if (typeof op.projectId !== 'string' || !UUID.test(op.projectId)) throw new Error('Invalid id')
  const path = `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${op.projectId}/vault`

  if (op.kind === 'projectVault') return { method: 'GET', path }
  if (op.kind === 'placeVaultKey') {
    const { item, to, on, audience } = op

    if (typeof item !== 'string' || !UUID.test(item) || !['own', 'shared', 'none'].includes(to))
      throw new Error('Invalid key')
    if (audience !== undefined && !/^[a-f0-9]{64}$/u.test(audience)) throw new Error('Invalid key')

    return {
      method: 'POST',
      path: `${path}/keys`,
      body: { item, to, on, ...(audience ? { audience } : {}) },
    }
  }
  if (!Array.isArray(op.items) || !op.items.every((id) => typeof id === 'string' && UUID.test(id)))
    throw new Error('Invalid items')

  return { method: 'PUT', path, body: { items: op.items } }
}

const names = (value: unknown) =>
  (Array.isArray(value) ? value : []).filter((name) => typeof name === 'string')

function parseSharing(value: {
  audience?: unknown
  shared?: unknown
  closing?: unknown
}): ProjectVaultSharing | null {
  const audience = value.audience as Partial<ProjectVaultSharing['audience']> | undefined

  if (typeof audience?.version !== 'string') return null

  return {
    audience: {
      team: audience.team === true,
      people: names(audience.people),
      version: audience.version,
    },
    items: (Array.isArray(value.shared) ? value.shared : []).flatMap((item: unknown) => {
      const one = item as Partial<ProjectVaultSharing['items'][number]> | null

      return typeof one?.id === 'string' && typeof one.name === 'string'
        ? [
            {
              id: one.id,
              name: one.name,
              on: one.on === true,
              mine: one.mine === true,
              ownerName: typeof one.ownerName === 'string' ? one.ownerName : '',
              waiting: names(one.waiting),
            },
          ]
        : []
    }),
    closing: typeof value.closing === 'number' ? value.closing : 0,
  }
}

/** What the server sent; anything malformed is dropped. */
export function parseProjectVault(value: unknown): ProjectVault {
  const vault = value as {
    before?: unknown
    opened?: unknown
    items?: unknown
    audience?: unknown
    shared?: unknown
    closing?: unknown
  } | null

  return {
    before: vault?.before === true,
    opened: vault?.opened === true,
    items: (Array.isArray(vault?.items) ? vault.items : []).flatMap((item: unknown) => {
      const one = item as Partial<ProjectVault['items'][number]> | null

      return typeof one?.id === 'string' && typeof one.name === 'string'
        ? [{ id: one.id, name: one.name, on: one.on === true, added: one.added === true }]
        : []
    }),
    sharing: vault ? parseSharing(vault) : null,
  }
}
