// Which of the person's own Vault items a project may use (MEP-2945): names and ids, never a value.
// Only main turns these into paths, and the renderer's value is checked, not trusted.
import type { ProjectHttpRequest } from '../../src/mexerica/projects/http-request.ts'

export type ProjectVault = {
  /** They were in the project when this began: all their items go on as before until they choose. */
  before: boolean
  /** Others came to see a project that was theirs alone, so their items stopped. */
  opened: boolean
  items: { id: string; name: string; on: boolean }[]
}

export type VaultOperation =
  | { kind: 'projectVault'; projectId: string }
  /** All the ids turned on; an empty list is a choice too. */
  | { kind: 'chooseVault'; projectId: string; items: string[] }

const UUID = /^[a-f0-9-]{36}$/u

export const isVaultOperation = (op: { kind?: unknown } | null | undefined): op is VaultOperation =>
  op?.kind === 'projectVault' || op?.kind === 'chooseVault'

export function vaultRequest(teamId: string, op: VaultOperation): ProjectHttpRequest {
  if (typeof teamId !== 'string' || !/^[\w.:-]{1,128}$/u.test(teamId)) throw new Error('Invalid id')
  if (typeof op.projectId !== 'string' || !UUID.test(op.projectId)) throw new Error('Invalid id')
  const path = `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${op.projectId}/vault`

  if (op.kind === 'projectVault') return { method: 'GET', path }
  if (!Array.isArray(op.items) || !op.items.every((id) => typeof id === 'string' && UUID.test(id)))
    throw new Error('Invalid items')

  return { method: 'PUT', path, body: { items: op.items } }
}

/** What the server sent; anything malformed is dropped. */
export function parseProjectVault(value: unknown): ProjectVault {
  const vault = value as { before?: unknown; opened?: unknown; items?: unknown } | null

  return {
    before: vault?.before === true,
    opened: vault?.opened === true,
    items: (Array.isArray(vault?.items) ? vault.items : []).flatMap((item: unknown) => {
      const one = item as Partial<ProjectVault['items'][number]> | null

      return typeof one?.id === 'string' && typeof one.name === 'string'
        ? [{ id: one.id, name: one.name, on: one.on === true }]
        : []
    }),
  }
}
