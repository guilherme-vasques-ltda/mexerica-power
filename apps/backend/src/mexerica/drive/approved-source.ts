// The Drive copy is independent. A project reference stays private and follows
// the copy across file moves or renames. A changed text never inherits approval.
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { parsed } from '../bot-storage/http'
import { createSchema } from './schema'

import { storageFiles } from '../bot-storage/store'
import { readDeliverableVersion } from '../projects/deliverables/history-service'
import { changed, writable } from '../projects/deliverables/service'
import { mongoDeliverableStore } from '../projects/deliverables/store'
import { mongoProjectStore } from '../projects/store'

import { actorFor, denied } from './access'

import type { Actor } from './access'
import type { DocumentRow, Revision } from './storage'
import type { ProjectActor } from '../projects/service'

export type ApprovedSource = {
  projectId: string
  deliverableId: string
  revision: number
  receipt: string
}

const deps = { projects: mongoProjectStore, store: mongoDeliverableStore, now: () => new Date() }
const person = (actor: Actor): ProjectActor => ({
  teamId: actor.teamId,
  userId: actor.userId,
  role: actor.teamAdmin ? 'ADMINISTRATOR' : actor.teamWriter ? 'EDITOR' : 'VIEWER',
})

export const approvalsOn = () =>
  config.mexericaProjectDeliverables && config.mexericaDeliverableApprovals

async function original(actor: Actor, source: ApprovedSource) {
  return readDeliverableVersion(
    deps,
    person(actor),
    source.projectId,
    source.deliverableId,
    source.revision,
  )
}

export async function validatedCreation(actor: Actor, body: unknown) {
  const input = parsed(createSchema, body)

  if (input.approvedSource) await checkSource(actor, input.approvedSource, input)

  return input
}

async function checkSource(
  actor: Actor,
  source: ApprovedSource,
  input: { content: string; scope: string; folder: string; template: boolean },
) {
  if (!approvalsOn() || actor.botId || input.scope !== 'personal' || input.folder || input.template)
    return denied()
  await writable(deps, person(actor), source.projectId, source.deliverableId)
  const saved = await original(actor, source)

  if (saved.link || saved.approval?.id !== source.receipt || input.content !== saved.content)
    throw changed()
}

export async function checkCreatedSource(actor: Actor, row: DocumentRow, content: string) {
  if (row.approvedSource)
    await checkSource(await actorFor(actor.teamId, actor.userId, actor.botId), row.approvedSource, {
      content,
      scope: row.scope,
      folder: row.head.folder,
      template: row.head.template,
    })
}

// This is only for the signed-in manager. Never include project ids in a public
// invitation or attach a fresh approval to an earlier receipt.
export async function sourceOf(actor: Actor, row: DocumentRow, rev?: Revision) {
  const source = row.approvedSource

  if (!source || !rev || !approvalsOn() || actor.botId) return
  try {
    const saved = await original(actor, source)
    const digest = createHash('sha256').update(saved.content).digest('hex')
    const file = await storageFiles().findOne(
      {
        _id: rev.fileId,
        teamId: actor.teamId,
        state: 'ready',
        'origin.kind': 'document',
        trashedAt: { $exists: false },
      },
      { projection: { sha256: 1 } },
    )

    return {
      title: saved.title,
      revision: saved.revision,
      edited: file?.sha256 !== digest,
      approved: Boolean(file && file.sha256 === digest && saved.approval?.id === source.receipt),
    }
  } catch (error) {
    if (error instanceof AppError && (error.status === 403 || error.status === 404)) return
    throw error
  }
}
