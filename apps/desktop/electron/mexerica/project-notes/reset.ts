// Starting a team's private notes over (MEP-501), for a person who lost every device that held the
// key: a new key, named on the server, and the notes sealed with any older key deleted, since
// nobody can read them any more. The person confirms this knowing the old notes are lost.
import { call } from '../../atlas/client.ts'
import { allItems, fail } from '../../vault/vault.ts'

import { keepKeyring } from './key-cache.ts'
import { deviceView, keyCheck, keyringName, keyState, notesBase, writeKeyring } from './keyring.ts'
import { newKeyId, newNoteKey } from './seal.ts'

export async function startOver(teamId: string): Promise<void> {
  const view = await deviceView()

  if (!view) throw fail('Add this device to your vault in Settings to keep private notes.')
  const id = newKeyId()
  const key = newNoteKey().toString('base64')
  const ring = { current: id, keys: { [id]: key } }
  const seen = (await allItems()).find((i) => i.name === keyringName(teamId))?.updatedAt ?? null
  const before = await keyState(teamId)

  await writeKeyring(teamId, ring, seen, view, true)
  await view.local.startTeamOver(teamId, { [id]: keyCheck(key) })
  await keepKeyring(teamId, { ...ring, readers: view.wrapTo.map((d) => d.id) }, 'replace')
  await call(
    'PUT',
    `${notesBase(teamId)}/notes/key`,
    { from: before.keyId, to: id },
    { retry: false },
  )
  for (const old of Object.keys(before.entries).filter((keyId) => keyId !== id))
    await call(
      'DELETE',
      `${notesBase(teamId)}/notes/sealed?keyId=${encodeURIComponent(old)}`,
      undefined,
      {
        retry: false,
      },
    )
}
