// The versions and the trash of a project's deliverables (MEP-1307), as the server sends them and
// as the app calls them through the same project bridge the deliverables use.
import { parseAtlasError } from '../../../api/errors.ts'

import { DeliverablesError } from './client.ts'
import { isDeliverableKind, isDeliverableStatus } from './contract.ts'
import { parseDeliverableAnswer, parseSource, parseSummary } from './parse.ts'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract.ts'
import type {
  Deliverable,
  DeliverableKind,
  DeliverableSource,
  DeliverableStatus,
  DeliverableSummary,
} from './contract.ts'
import type { DeliverableHistoryOperation } from './historyContract.ts'

export type DeliverableVersion = {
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

type Bridge = { mexericaProjects(team: string, op: ProjectOperation): Promise<ProjectResponse> }

async function request(teamId: string, op: DeliverableHistoryOperation): Promise<unknown> {
  const api = window.api as Bridge | undefined

  if (!api || typeof api.mexericaProjects !== 'function')
    throw new DeliverablesError('Projects unavailable', 0)
  const response = await api.mexericaProjects(teamId, op as ProjectOperation)

  if (!response.ok) {
    const parsed = parseAtlasError(new Error(response.message))

    throw new DeliverablesError(response.message, response.status, parsed.code)
  }

  return response.value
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

const answer = (value: unknown): Deliverable => {
  const item = parseDeliverableAnswer(value)

  if (!item) throw new DeliverablesError('Unexpected deliverable answer', 0)

  return item
}

/** Whether this server keeps versions and a trash; an older one says no. */
export async function deliverableHistoryEnabled(teamId: string): Promise<boolean> {
  const api = window.api as Bridge | undefined

  try {
    if (!api || typeof api.mexericaProjects !== 'function') return false
    const response = await api.mexericaProjects(teamId, { kind: 'capabilities' })

    if (!response.ok) return false
    const value = response.value as { deliverables?: unknown; deliverableHistory?: unknown } | null

    return value?.deliverables === 1 && value.deliverableHistory === 1
  } catch {
    return false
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

  if (!version || version.content === undefined)
    throw new DeliverablesError('Unexpected version answer', 0)

  return version
}

export const restoreVersion = async (
  teamId: string,
  projectId: string,
  deliverableId: string,
  revision: number,
  expectedRevision: number,
) =>
  answer(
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
  answer(await request(teamId, { kind: 'restoreTrashedDeliverable', projectId, deliverableId }))

export async function purgeTrashed(teamId: string, projectId: string, deliverableId: string) {
  await request(teamId, { kind: 'purgeTrashedDeliverable', projectId, deliverableId })
}
