// The versions and the trash of a project's deliverables (MEP-1307): the operations and the
// requests they make. Each value is checked before it leaves the app.
export type DeliverableHistoryOperation =
  | { kind: 'deliverableApprovals'; projectId: string }
  | {
      kind: 'decideApproval'
      projectId: string
      deliverableId: string
      revision: number
      expectedApproval: string | null
    }
  | { kind: 'deliverableVersions'; projectId: string; deliverableId: string }
  | { kind: 'deliverableVersion'; projectId: string; deliverableId: string; revision: number }
  | {
      kind: 'restoreDeliverableVersion'
      projectId: string
      deliverableId: string
      revision: number
      expectedRevision: number
    }
  | { kind: 'deliverableTrash'; projectId: string }
  | { kind: 'restoreTrashedDeliverable'; projectId: string; deliverableId: string }
  | { kind: 'purgeTrashedDeliverable'; projectId: string; deliverableId: string }

export const HISTORY_OPERATION_KINDS = [
  'deliverableApprovals',
  'decideApproval',
  'deliverableVersions',
  'deliverableVersion',
  'restoreDeliverableVersion',
  'deliverableTrash',
  'restoreTrashedDeliverable',
  'purgeTrashedDeliverable',
] as const

const KINDS = new Set<unknown>(HISTORY_OPERATION_KINDS)

export const isHistoryOperation = (op: { kind?: unknown }): op is DeliverableHistoryOperation =>
  KINDS.has(op.kind)

const revisionValue = (value: unknown): number => {
  if (Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) < 1e9)
    return value as number
  throw new Error('Invalid revision')
}

/** The request for one history or trash operation, under the deliverables routes at `base`. */
export function historyRequest(
  base: string,
  op: DeliverableHistoryOperation,
  uuid: (value: unknown) => string,
): { method: 'GET' | 'POST' | 'DELETE'; path: string; body?: unknown } {
  const project = `${base}/${uuid(op.projectId)}`

  switch (op.kind) {
    case 'deliverableApprovals':
      return { method: 'GET', path: `${project}/approvals` }
    case 'decideApproval':
      return {
        method: 'POST',
        path: `${project}/${uuid(op.deliverableId)}/versions/${String(revisionValue(op.revision))}/approval`,
        body: { expectedApproval: op.expectedApproval === null ? null : uuid(op.expectedApproval) },
      }

    case 'deliverableVersions':
      return { method: 'GET', path: `${project}/${uuid(op.deliverableId)}/versions` }
    case 'deliverableVersion':
      return {
        method: 'GET',
        path: `${project}/${uuid(op.deliverableId)}/versions/${String(revisionValue(op.revision))}`,
      }
    case 'restoreDeliverableVersion':
      return {
        method: 'POST',
        path: `${project}/${uuid(op.deliverableId)}/versions/${String(revisionValue(op.revision))}/restore`,
        body: { expectedRevision: revisionValue(op.expectedRevision) },
      }
    case 'deliverableTrash':
      return { method: 'GET', path: `${project}/trash` }
    case 'restoreTrashedDeliverable':
      return { method: 'POST', path: `${project}/trash/${uuid(op.deliverableId)}/restore` }
    case 'purgeTrashedDeliverable':
      return { method: 'DELETE', path: `${project}/trash/${uuid(op.deliverableId)}` }
  }
  throw new Error('Invalid deliverables request')
}
