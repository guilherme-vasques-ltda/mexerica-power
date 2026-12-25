// Deliverables (MEP-1296) as the app calls them: the same project bridge `projects/client.ts`
// uses, with operations main turns into the deliverables routes. Read failures keep the HTTP
// status and the server code so the page says what happened in words.
import {
  ProjectBridgeError,
  projectRequest as request,
  projectsApi,
  projectsOffer,
} from '../project-bridge.ts'

import { parseDeliverableAnswer, parseDeliverableList } from './parse.ts'

import type {
  Deliverable,
  DeliverableChanges,
  DeliverableDraft,
  DeliverableFilter,
  DeliverableSummary,
} from './contract.ts'

/** Whether this server offers project deliverables; an older one says no. */
export const deliverablesEnabled = (teamId: string) => projectsOffer(teamId, 'deliverables')

/** Whether this server reads a cited deliverable with the citer's access (MEP-1308). */
export const deliverableMentionsEnabled = (teamId: string) =>
  projectsOffer(teamId, 'deliverables', 'deliverableMentions')

export function deliverableAnswer(value: unknown): Deliverable {
  const item = parseDeliverableAnswer(value)

  if (!item) throw new ProjectBridgeError('Unexpected deliverable answer', 0)

  return item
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
  return deliverableAnswer(await request(teamId, { kind: 'deliverable', projectId, deliverableId }))
}

export async function createDeliverable(
  teamId: string,
  projectId: string,
  draft: DeliverableDraft,
): Promise<Deliverable> {
  return deliverableAnswer(await request(teamId, { kind: 'createDeliverable', projectId, draft }))
}

export async function updateDeliverable(
  teamId: string,
  projectId: string,
  deliverableId: string,
  expectedRevision: number,
  changes: DeliverableChanges,
): Promise<Deliverable> {
  return deliverableAnswer(
    await request(teamId, {
      kind: 'updateDeliverable',
      projectId,
      deliverableId,
      expectedRevision,
      changes,
    }),
  )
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
  error instanceof ProjectBridgeError &&
  error.status === 409 &&
  (error.code === 'deliverable_changed' || !error.code)

export const isDeliverableFull = (error: unknown): boolean =>
  error instanceof ProjectBridgeError && error.code === 'project_deliverables_full'

export const isDeliverableForbidden = (error: unknown): boolean =>
  error instanceof ProjectBridgeError &&
  (error.code === 'forbidden' || error.code === 'project_people_only' || error.status === 403)

export const isDeliverableMissing = (error: unknown): boolean =>
  error instanceof ProjectBridgeError &&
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
    throw new ProjectBridgeError('Save dialog unavailable', 0)

  return api.mexericaSaveDeliverablesZip(defaultPath, bytes)
}
