// C2 on the app (MEP-501): when a device that held the notes key leaves the person's vault, this
// device makes a new key, names it on the server, seals every note again under it, and drops an
// old key only once the server counts no note left on it. Each step can stop and resume: a note
// already under the new key is skipped, and the keyring keeps every key still in use.
import { call } from '../../atlas/client.ts'

import {
  deviceView,
  errorCode,
  keyCheck,
  keyState,
  notesBase,
  readKeyring,
  writeKeyring,
} from './keyring.ts'
import { localState } from './local-state.ts'
import { openRow, rowBinding, sealedRows } from './rows.ts'
import { newKeyId, newNoteKey, sealNote } from './seal.ts'

import type { DeviceView, Keyring } from './keyring.ts'

/** Rotates when a reader sealed into the keyring is no longer one of the person's devices. */
export async function rotateIfReaderLeft(teamId: string, given?: DeviceView | null): Promise<void> {
  const view = given === undefined ? await deviceView() : given
  const read = await readKeyring(teamId, view)

  if (read.state !== 'ready') return
  const epoch = (await keyState(teamId)).keyId

  // A rotation that stopped after writing the keyring but before moving the epoch: finish it.
  if (epoch && epoch !== read.ring.current && read.ring.keys[epoch]) {
    try {
      await call(
        'PUT',
        `${notesBase(teamId)}/notes/key`,
        { from: epoch, to: read.ring.current },
        { retry: false },
      )
    } catch (error) {
      if (errorCode(error) === 'note_key_changed') return
      throw error
    }
    await finishRotation(teamId, read.ring)

    return
  }
  if (!view) return
  const live = new Set(view.devices.map((d) => d.id))

  if ((read.ring.readers ?? []).some((id) => !live.has(id)))
    await rotate(teamId, read.ring, read.updatedAt)
  else if (Object.keys(read.ring.keys).length > 1) await finishRotation(teamId, read.ring)
}

/** A new key for what comes next; what a removed device already read stays with it. */
export async function rotate(teamId: string, ring: Keyring, seen: string): Promise<void> {
  if ((await keyState(teamId)).keyId !== ring.current) return
  const id = newKeyId()
  // Keys retired before stay retired: every device that saw them still checks for them.
  const next: Keyring = {
    current: id,
    keys: { ...ring.keys, [id]: newNoteKey().toString('base64') },
    ...(ring.retired ? { retired: ring.retired } : {}),
  }

  try {
    // The keyring first: a key the server names is always one some device of the person holds.
    await writeKeyring(teamId, next, seen, undefined, true)
    await call(
      'PUT',
      `${notesBase(teamId)}/notes/key`,
      { from: ring.current, to: id },
      { retry: false },
    )
  } catch (error) {
    // Another device of the person rotated first; its keyring wins and this one reads it later.
    if (['vault_item_changed', 'note_key_changed'].includes(errorCode(error) ?? '')) return
    throw error
  }
  await finishRotation(teamId, next)
}

/** Seals every readable note under the current key, then drops the keys no note uses any more. */
async function finishRotation(teamId: string, ring: Keyring): Promise<void> {
  const { userId } = await localState()
  const key = Buffer.from(ring.keys[ring.current] ?? '', 'base64')

  for (const row of await sealedRows(teamId)) {
    if (row.keyId === ring.current) continue
    const text = openRow(ring, teamId, userId, row)

    if (text === null) continue
    try {
      await call(
        'PATCH',
        `${notesBase(teamId)}/notes/sealed/${row.id}`,
        {
          version: row.version,
          kind: row.kind,
          ...sealNote(key, rowBinding(teamId, userId, row, row.version + 1, ring.current), text),
        },
        { retry: false },
      )
    } catch (error) {
      // Edited elsewhere meanwhile: the next pass seals it again. A newer rotation: stop here.
      if (errorCode(error) === 'note_key_changed') return
      if (errorCode(error) !== 'conflict') throw error
    }
  }
  await dropUnusedKeys(teamId)
}

async function dropUnusedKeys(teamId: string): Promise<void> {
  const [state, read] = await Promise.all([keyState(teamId), readKeyring(teamId)])

  if (read.state !== 'ready' || state.keyId !== read.ring.current) return
  const unused = Object.keys(read.ring.keys).filter(
    (id) => id !== read.ring.current && !(state.entries[id] ?? 0),
  )

  if (!unused.length) return
  const keys = Object.fromEntries(
    Object.entries(read.ring.keys).filter(([id]) => !unused.includes(id)),
  )
  // A retired key keeps its check, so this and other devices still see the keyring as theirs.
  const retired = { ...read.ring.retired }

  for (const id of unused) retired[id] = keyCheck(read.ring.keys[id] ?? '')
  await writeKeyring(teamId, { ...read.ring, keys, retired }, read.updatedAt).catch(
    (error: unknown) => {
      if (errorCode(error) !== 'vault_item_changed') throw error
    },
  )
}
