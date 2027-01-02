// "Só eu" notes and decisions of a project (MEP-501), sealed and opened only in this main process.
// The server keeps ciphertext; the renderer gets the text of the person's own notes to show.
import { randomUUID } from 'node:crypto'

import { NOTE_LIMITS } from '../../../src/mexerica/projects/contract.ts'
import { call } from '../../atlas/client.ts'
import { fingerprint } from '../../vault/crypto.ts'
import { fail } from '../../vault/vault.ts'

import { currentKey } from './current-key.ts'
import { archivedKeys } from './key-cache.ts'
import {
  confirmKeyring,
  deviceView,
  errorCode,
  notesBase,
  readKeyring,
  writeKeyring,
} from './keyring.ts'
import { localState } from './local-state.ts'
import { startOver } from './reset.ts'
import { rotateIfReaderLeft } from './rotation.ts'
import { openRow, sealedRows } from './rows.ts'
import { sealNote } from './seal.ts'

import type { AnyProjectOperation } from '../../../shared/mexerica/project-folders.ts'
import type { NoteDraft } from '../../../src/mexerica/projects/contract.ts'
import type {
  PrivateDevice,
  PrivateNote,
  PrivateNotes,
  PrivateOperation,
} from '../../../src/mexerica/projects/private-contract.ts'

const ID = /^[a-f0-9-]{36}$/u

function checkId(id: unknown): string {
  if (typeof id !== 'string' || !ID.test(id)) throw fail('Invalid id')

  return id
}

function checkDraft(draft: unknown): NoteDraft {
  const d = draft as Partial<NoteDraft> | null

  if (
    !d ||
    (d.kind !== 'note' && d.kind !== 'decision') ||
    typeof d.text !== 'string' ||
    !d.text.trim() ||
    d.text.length > NOTE_LIMITS[d.kind]
  )
    throw fail('Invalid note')

  return { kind: d.kind, text: d.text }
}

export async function listPrivate(teamId: string, projectId: string): Promise<PrivateNotes> {
  checkId(projectId)
  const local = await localState()
  const view = await deviceView(local)

  // A device that left the person's vault since the key was wrapped: rotate first (C2).
  await rotateIfReaderLeft(teamId, view).catch(() => null)
  const rows = await sealedRows(teamId, projectId)
  const read = await readKeyring(teamId, view)
  // Keys set aside after a start over made elsewhere still open the notes they sealed: only for
  // reading here, never to seal again under the new key.
  const ring =
    read.state === 'ready'
      ? { ...read.ring, keys: { ...(await archivedKeys(teamId)), ...read.ring.keys } }
      : null
  const seen: Record<string, number> = {}
  let rolledBack = false
  const items = rows.map((row): PrivateNote => {
    const at = `${teamId}:${row.id}`

    if ((local.seen[at] ?? 0) > row.version) rolledBack = true
    else seen[at] = row.version

    return {
      id: row.id,
      kind: row.kind,
      version: row.version,
      updatedAt: row.updatedAt,
      text: openRow(ring, teamId, local.userId, row),
    }
  })

  await local.save({ seen })

  return {
    key: read.state,
    items,
    rolledBack,
    ...(read.state === 'ready' || read.state === 'unverified' || read.state === 'restarted'
      ? { code: read.code }
      : {}),
  }
}

/** One write, sealed again under the newest key when a rotation elsewhere moved it (409). */
async function sealedWrite(
  teamId: string,
  write: (keyId: string, key: Buffer) => Promise<unknown>,
) {
  const view = await deviceView()

  // Never seal a new note with a key a departed device still holds (C2).
  await rotateIfReaderLeft(teamId, view)
  for (let attempt = 0; ; attempt++) {
    const { keyId, key } = await currentKey(teamId, attempt === 0 ? view : undefined)

    try {
      return await write(keyId, key)
    } catch (error) {
      if (attempt > 0 || errorCode(error) !== 'note_key_changed') throw error
    }
  }
}

export async function addPrivate(teamId: string, projectId: string, draft: unknown) {
  const note = checkDraft(draft)
  const { userId } = await localState()
  const entryId = randomUUID()

  checkId(projectId)
  await sealedWrite(teamId, (keyId, key) =>
    call(
      'POST',
      `${notesBase(teamId)}/${projectId}/notes/sealed`,
      {
        id: entryId,
        kind: note.kind,
        ...sealNote(
          key,
          { teamId, projectId, entryId, authorId: userId, version: 1, keyId, kind: note.kind },
          note.text,
        ),
      },
      { retry: false },
    ),
  )
}

/** The server moves the note to `version + 1`, so that is the version sealed into it. */
export async function editPrivate(
  teamId: string,
  projectId: string,
  noteId: string,
  version: number,
  draft: unknown,
) {
  const note = checkDraft(draft)
  const { userId } = await localState()

  checkId(projectId)
  checkId(noteId)
  if (!Number.isSafeInteger(version) || version < 1) throw fail('Invalid version')
  await sealedWrite(teamId, (keyId, key) =>
    call(
      'PATCH',
      `${notesBase(teamId)}/notes/sealed/${noteId}`,
      {
        version,
        kind: note.kind,
        ...sealNote(
          key,
          {
            teamId,
            projectId,
            entryId: noteId,
            authorId: userId,
            version: version + 1,
            keyId,
            kind: note.kind,
          },
          note.text,
        ),
      },
      { retry: false },
    ),
  )
}

export async function dropPrivate(teamId: string, noteId: string) {
  await call('DELETE', `${notesBase(teamId)}/notes/sealed/${checkId(noteId)}`, undefined, {
    retry: false,
  })
}

/** The person's own devices that may hold the notes key, and which hold it now. */
export async function privateDevices(teamId: string): Promise<PrivateDevice[]> {
  const view = await deviceView()

  if (!view) return []
  const read = await readKeyring(teamId, view)
  const holding = read.state === 'ready' ? read.deviceIds : []

  return view.devices.map((d) => ({
    id: d.id,
    name: d.name,
    fingerprint: fingerprint(Buffer.from(d.publicKey, 'base64')),
    thisDevice: d.id === view.own.deviceId,
    reads: holding.includes(d.id),
  }))
}

/**
 * Lets one more of the person's devices read their private notes, only with the key whose
 * fingerprint they compared on both screens: one swapped in since then is refused.
 */
export async function trustPrivateDevice(teamId: string, deviceId: string, confirmed: string) {
  const local = await localState()
  const target = (await deviceView(local))?.devices.find((d) => d.id === deviceId)

  if (!target || fingerprint(Buffer.from(target.publicKey, 'base64')) !== confirmed)
    throw fail('That device’s key changed since you compared it. Nothing was shared.')
  await local.save({ trusted: [confirmed] })
  const view = await deviceView()
  const read = await readKeyring(teamId, view)

  if (read.state === 'ready') await writeKeyring(teamId, read.ring, read.updatedAt, view)
}

const PRIVATE_KINDS = new Set<string>([
  'privateNotes',
  'addPrivate',
  'editPrivate',
  'dropPrivate',
  'privateDevices',
  'trustPrivate',
  'confirmPrivateKey',
  'startPrivateOver',
] satisfies PrivateOperation['kind'][])

/** The "só eu" operations main answers itself, or null for any other. */
export async function privateOperation(
  teamId: string,
  op: AnyProjectOperation,
): Promise<{ ok: true; value: unknown } | null> {
  if (!PRIVATE_KINDS.has((op as { kind?: unknown } | null)?.kind as string)) return null
  const value = await runPrivate(teamId, op as PrivateOperation)

  return { ok: true, value: value ?? null }
}

function runPrivate(teamId: string, op: PrivateOperation): Promise<unknown> {
  switch (op.kind) {
    case 'privateNotes':
      return listPrivate(teamId, op.projectId)
    case 'addPrivate':
      return addPrivate(teamId, op.projectId, op.note)
    case 'editPrivate':
      return editPrivate(teamId, op.projectId, op.noteId, op.version, op.note)
    case 'confirmPrivateKey':
      return confirmKeyring(teamId, op.code)
    case 'startPrivateOver':
      return startOver(teamId)
    case 'dropPrivate':
      return dropPrivate(teamId, op.noteId)
    case 'privateDevices':
      return privateDevices(teamId)
    case 'trustPrivate':
      return trustPrivateDevice(teamId, op.deviceId, op.fingerprint)
  }
}
