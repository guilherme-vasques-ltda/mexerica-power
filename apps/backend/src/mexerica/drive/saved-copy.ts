// A document created under an id that names it (a copy key or a captured selection) is found again
// instead of made twice; a changed or archived one is never made again.
import { conflict, documents } from './storage'

import type { Actor } from './access'
import type { DriveDoc, DriveInput } from './contract'
import type { DocumentRow } from './storage'

export async function savedCopy(
  actor: Actor,
  id: string,
  input: Pick<DriveInput, 'title' | 'folder' | 'template' | 'content'>,
  read: (row: DocumentRow) => Promise<DriveDoc>,
) {
  const prior = await documents().findOne({ _id: id, ownerId: actor.userId, teamId: actor.teamId })

  if (!prior) return
  const { version, title, folder, template } = prior.head
  const same = title === input.title && folder === input.folder && template === input.template

  if (prior.archived || version !== 1 || !same) return conflict()
  const doc = await read(prior)

  if (doc.content !== input.content) return conflict()

  return doc
}
