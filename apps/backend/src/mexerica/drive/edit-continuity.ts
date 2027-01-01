// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { storageFiles } from '../bot-storage/store'

import { actorFor, permissions } from './access'
import { lastEdit } from './last-edit'
import { documents } from './storage'
import { driveAudience } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { UIMessage } from 'ai'

type Edit = NonNullable<ReturnType<typeof lastEdit>>

// Read only the fields required for access. Even a title can carry instructions.
async function verify(ctx: PreviewToolContext, edit: Edit) {
  const audience = await driveAudience(ctx)

  if (!audience || audience.room) return false
  const { teamId, sessionId, userId } = audience.bot
  const filter = {
    _id: edit.id,
    teamId,
    archived: false,
    'head.version': edit.version,
    'head.author': sessionId,
  }
  const row = await documents().findOne(filter, {
    projection: {
      'head.fileId': 1,
      scope: 1,
      ref: 1,
      ownerId: 1,
      grants: 1,
      archived: 1,
      sequence: 1,
    },
  })

  if (!row) return false
  const actor = await actorFor(teamId, userId, sessionId)

  if (!(await permissions(actor)(row))) return false
  const file = await storageFiles().findOne(
    {
      _id: row.head.fileId,
      teamId,
      folder: edit.id,
      state: 'ready',
      'origin.kind': 'document',
      trashedAt: { $exists: false },
    },
    { projection: { _id: 1 } },
  )

  if (!file) return false
  const current = await driveAudience(ctx)

  if (!current || current.room || current.bot.sessionId !== sessionId) return false

  // A grant can be withdrawn without changing the document version.
  return Boolean(
    await documents().findOne({ ...filter, sequence: row.sequence }, { projection: { _id: 1 } }),
  )
}

export async function editContinuity(ctx: PreviewToolContext, prior: UIMessage[]) {
  const edit = lastEdit(prior)

  if (!edit || !(await verify(ctx, edit).catch(() => false))) return null

  return `Last saved Drive document: ${edit.id} (version ${edit.version}).`
}
