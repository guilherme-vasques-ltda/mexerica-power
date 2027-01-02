// The person's sealed notes as the server keeps them, and how one is opened with a keyring.
import { call } from '../../atlas/client.ts'

import { notesBase } from './keyring.ts'
import { NOTE_ALG, openNote } from './seal.ts'

import type { Keyring } from './keyring.ts'
import type { NoteBinding } from './seal.ts'
import type { NoteKind } from '../../../src/mexerica/projects/contract.ts'

export type ServerSealed = {
  id: string
  projectId: string
  kind: NoteKind
  ciphertext: string
  nonce: string
  keyId: string
  alg: string
  version: number
  updatedAt: string
}

/** The person's own sealed notes, of one project or of every project in the team. */
export async function sealedRows(teamId: string, projectId?: string): Promise<ServerSealed[]> {
  const query = projectId ? `?projectId=${projectId}` : ''
  const { items } = await call<{ items: ServerSealed[] }>(
    'GET',
    `${notesBase(teamId)}/notes/sealed${query}`,
  )

  return projectId ? items.filter((row) => row.projectId === projectId) : items
}

/** Everything a sealed note is bound to, at the version it is (or will be) stored with. */
export const rowBinding = (
  teamId: string,
  authorId: string,
  row: Pick<ServerSealed, 'id' | 'projectId' | 'kind'>,
  version: number,
  keyId: string,
): NoteBinding => ({
  teamId,
  projectId: row.projectId,
  entryId: row.id,
  authorId,
  version,
  keyId,
  kind: row.kind,
})

/** The note's text, or null when this keyring lacks its key or anything bound to it changed. */
export function openRow(ring: Keyring | null, teamId: string, authorId: string, row: ServerSealed) {
  const key = ring?.keys[row.keyId]

  if (!key || row.alg !== NOTE_ALG) return null

  return openNote(
    Buffer.from(key, 'base64'),
    rowBinding(teamId, authorId, row, row.version, row.keyId),
    row,
  )
}
