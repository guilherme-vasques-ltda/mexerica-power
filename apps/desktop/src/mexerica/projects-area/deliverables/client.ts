// Deliverables (MEP-1296) as the app calls them: the same project bridge `projects/client.ts`
// uses, with operations main turns into the deliverables routes. Read failures keep the HTTP
// status and the server code so the page says what happened in words.
import { parseAtlasError } from '../../../api/errors.ts'

import { parseDeliverableAnswer, parseDeliverableList } from './parse.ts'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract.ts'
import type {
  Deliverable,
  DeliverableChanges,
  DeliverableDraft,
  DeliverableFilter,
  DeliverableSummary,
  DeliverablesOperation,
} from './contract.ts'

export class DeliverablesError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'DeliverablesError'
    this.status = status
    this.code = code
  }
}

type ProjectsApi = {
  mexericaProjects(team: string, op: ProjectOperation): Promise<ProjectResponse>
  mexericaSaveDeliverablesZip?: (
    defaultPath: string,
    bytes: Uint8Array,
  ) => Promise<{ saved: boolean; path?: string }>
}

function projectsApi(): ProjectsApi {
  const api = window.api as ProjectsApi | undefined

  if (!api || typeof api.mexericaProjects !== 'function')
    throw new DeliverablesError('Projects unavailable', 0)

  return api
}

async function request(teamId: string, op: DeliverablesOperation): Promise<unknown> {
  const response = await projectsApi().mexericaProjects(teamId, op)

  if (!response.ok) {
    const parsed = parseAtlasError(new Error(response.message))

    throw new DeliverablesError(response.message, response.status, parsed.code)
  }

  return response.value
}

/** Whether this server offers project deliverables; an older one says no. */
export async function deliverablesEnabled(teamId: string): Promise<boolean> {
  try {
    const response = await projectsApi().mexericaProjects(teamId, { kind: 'capabilities' })

    if (!response.ok) return false
    const value = response.value as { deliverables?: unknown } | null

    return value?.deliverables === 1
  } catch {
    return false
  }
}

/** Whether this server reads a cited deliverable with the citer's access (MEP-1308). */
export async function deliverableMentionsEnabled(teamId: string): Promise<boolean> {
  try {
    const response = await projectsApi().mexericaProjects(teamId, { kind: 'capabilities' })

    if (!response.ok) return false
    const value = response.value as { deliverables?: unknown; deliverableMentions?: unknown } | null

    return value?.deliverables === 1 && value.deliverableMentions === 1
  } catch {
    return false
  }
}

export async function listDeliverables(
  teamId: string,
  projectId: string,
  filter?: DeliverableFilter,
): Promise<DeliverableSummary[]> {
  const value = await request(teamId, {
    kind: 'deliverables',
    projectId,
    ...(filter && Object.keys(filter).length > 0 ? { filter } : {}),
  })

  return parseDeliverableList(value)
}

export async function readDeliverable(
  teamId: string,
  projectId: string,
  deliverableId: string,
): Promise<Deliverable> {
  const item = parseDeliverableAnswer(
    await request(teamId, { kind: 'deliverable', projectId, deliverableId }),
  )

  if (!item) throw new DeliverablesError('Unexpected deliverable answer', 0)

  return item
}

export async function createDeliverable(
  teamId: string,
  projectId: string,
  draft: DeliverableDraft,
): Promise<Deliverable> {
  const item = parseDeliverableAnswer(
    await request(teamId, { kind: 'createDeliverable', projectId, draft }),
  )

  if (!item) throw new DeliverablesError('Unexpected deliverable answer', 0)

  return item
}

export async function updateDeliverable(
  teamId: string,
  projectId: string,
  deliverableId: string,
  expectedRevision: number,
  changes: DeliverableChanges,
): Promise<Deliverable> {
  const item = parseDeliverableAnswer(
    await request(teamId, {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision,
      changes,
    }),
  )

  if (!item) throw new DeliverablesError('Unexpected deliverable answer', 0)

  return item
}

export async function removeDeliverable(
  teamId: string,
  projectId: string,
  deliverableId: string,
  expectedRevision: number,
): Promise<void> {
  await request(teamId, {
    kind: 'removeDeliverable',
    projectId,
    deliverableId,
    expectedRevision,
  })
}

export const isDeliverableConflict = (error: unknown): boolean =>
  error instanceof DeliverablesError &&
  error.status === 409 &&
  (error.code === 'deliverable_changed' || !error.code)

export const isDeliverableFull = (error: unknown): boolean =>
  error instanceof DeliverablesError && error.code === 'project_deliverables_full'

export const isDeliverableForbidden = (error: unknown): boolean =>
  error instanceof DeliverablesError &&
  (error.code === 'forbidden' || error.code === 'project_people_only' || error.status === 403)

export const isDeliverableMissing = (error: unknown): boolean =>
  error instanceof DeliverablesError &&
  (error.status === 404 ||
    error.code === 'project_not_found' ||
    error.code === 'deliverable_not_found')

/** Asks where to save a ZIP the page built; main shows the native save dialog and writes it. */
export async function saveDeliverablesZip(
  defaultPath: string,
  bytes: Uint8Array,
): Promise<{ saved: boolean; path?: string }> {
  const api = projectsApi()

  if (typeof api.mexericaSaveDeliverablesZip !== 'function')
    throw new DeliverablesError('Save dialog unavailable', 0)

  return api.mexericaSaveDeliverablesZip(defaultPath, bytes)
}
