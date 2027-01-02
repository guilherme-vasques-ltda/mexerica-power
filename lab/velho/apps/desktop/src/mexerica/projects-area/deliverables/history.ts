// The versions and the trash of a project's deliverables (MEP-1307), as the server sends them and
// as the app calls them through the same project bridge the deliverables use.
import { ProjectBridgeError, projectRequest as request } from '../project-bridge.ts'

import { deliverableAnswer } from './client.ts'
import { isDeliverableKind, isDeliverableStatus } from './contract.ts'
import { parseSource, parseSummary } from './parse.ts'

import type {
  DeliverableKind,
  DeliverableSource,
  DeliverableStatus,
  DeliverableSummary,
} from './contract.ts'

export type DeliverableVersion = {
  link?: string
  approval?: { id: string; userId: string; at: string }
  revision: number
  kind: DeliverableKind
  title: string
  folder: string
  status: DeliverableStatus
  author: DeliverableSource
  createdAt: string
  /** Only when one version is read. */
  content?: string
}

export type TrashedDeliverable = DeliverableSummary & {
  deletedAt: string
  deletedBy: string
  purgeAfter: string
}

const items = (value: unknown): unknown[] => {
  const list = (value as { items?: unknown } | null)?.items

  return Array.isArray(list) ? list : []
}

/** One version as the server sent it, or null when it does not fit. */
export function parseVersion(value: unknown): DeliverableVersion | null {
  const v = value as Partial<DeliverableVersion> | null
  const author = parseSource(v?.author)
  const revision = v?.revision

  if (
    !v ||
    !author ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !isDeliverableKind(v.kind) ||
    typeof v.title !== 'string' ||
    typeof v.folder !== 'string' ||
    !isDeliverableStatus(v.status) ||
    typeof v.createdAt !== 'string'
  )
    return null

  return {
    revision,
    kind: v.kind,
    ...(typeof v.link === 'string' ? { link: v.link } : {}),
    ...(v.approval &&
    typeof v.approval.id === 'string' &&
    typeof v.approval.userId === 'string' &&
    typeof v.approval.at === 'string'
      ? { approval: v.approval }
      : {}),
    title: v.title,
    folder: v.folder,
    status: v.status,
    author,
    createdAt: v.createdAt,
    ...(typeof v.content === 'string' ? { content: v.content } : {}),
  }
}

/** One deliverable in the trash, or null when it does not fit. */
export function parseTrashed(value: unknown): TrashedDeliverable | null {
  const summary = parseSummary(value)
  const row = value as Partial<TrashedDeliverable> | null

  if (
    !summary ||
    typeof row?.deletedAt !== 'string' ||
    typeof row.purgeAfter !== 'string' ||
    typeof row.deletedBy !== 'string'
  )
    return null

  return {
    ...summary,
    deletedAt: row.deletedAt,
    deletedBy: row.deletedBy,
    purgeAfter: row.purgeAfter,
  }
}

export const listVersions = async (teamId: string, projectId: string, deliverableId: string) =>
  items(await request(teamId, { kind: 'deliverableVersions', projectId, deliverableId })).flatMap(
    (row) => parseVersion(row) ?? [],
  )

export async function readVersion(
  teamId: string,
  projectId: string,
  deliverableId: string,
  revision: number,
): Promise<DeliverableVersion> {
  const value = await request(teamId, {
    kind: 'deliverableVersion',
    projectId,
    deliverableId,
    revision,
  })
  const version = parseVersion((value as { item?: unknown } | null)?.item)

  if (version?.content === undefined) throw new ProjectBridgeError('Unexpected version answer', 0)

  return version
}

export const restoreVersion = async (
  teamId: string,
  projectId: string,
  deliverableId: string,
  revision: number,
  expectedRevision: number,
) =>
  deliverableAnswer(
    await request(teamId, {
      kind: 'restoreDeliverableVersion',
      projectId,
      deliverableId,
      revision,
      expectedRevision,
    }),
  )

export const listTrash = async (teamId: string, projectId: string) =>
  items(await request(teamId, { kind: 'deliverableTrash', projectId })).flatMap(
    (row) => parseTrashed(row) ?? [],
  )

export const restoreTrashed = async (teamId: string, projectId: string, deliverableId: string) =>
  deliverableAnswer(
    await request(teamId, { kind: 'restoreTrashedDeliverable', projectId, deliverableId }),
  )

export async function purgeTrashed(teamId: string, projectId: string, deliverableId: string) {
  await request(teamId, { kind: 'purgeTrashedDeliverable', projectId, deliverableId })
}

export const decideApproval = (
  teamId: string,
  projectId: string,
  deliverableId: string,
  version: DeliverableVersion,
) =>
  request(teamId, {
    kind: 'decideApproval',
    projectId,
    deliverableId,
    revision: version.revision,
    expectedApproval: version.approval?.id ?? null,
  })

export const listApprovals = async (teamId: string, projectId: string) =>
  items(await request(teamId, { kind: 'deliverableApprovals', projectId }))
    .flatMap((row) => {
      const version = parseVersion(row)
      const id = (row as { deliverableId?: unknown } | null)?.deliverableId

      return version?.approval && !version.link && typeof id === 'string'
        ? [{ ...version, approval: version.approval, deliverableId: id }]
        : []
    })
    .sort(
      (a, b) =>
        a.folder.localeCompare(b.folder) ||
        a.title.localeCompare(b.title) ||
        a.deliverableId.localeCompare(b.deliverableId) ||
        a.revision - b.revision,
    )
