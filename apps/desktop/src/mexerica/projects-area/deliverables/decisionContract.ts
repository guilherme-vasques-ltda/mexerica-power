type VersionRef = { id: string; revision: number }
type CheckFields = { projectId: string; noteId: string }

export type DecisionOperation =
  | { kind: 'deadlineAlerts' }
  | ({ kind: 'readDeliveryCheck' } & CheckFields)
  | ({
      kind: 'saveDeliveryCheck'
      decisionVersion: number
      expectedId: string | null
      deliverables: [VersionRef, VersionRef] | null
    } & CheckFields)

export const DECISION_OPERATION_KINDS = [
  'deadlineAlerts',
  'readDeliveryCheck',
  'saveDeliveryCheck',
] as const

export function decisionRequest(
  base: string,
  op: DecisionOperation,
  uuid: (value: unknown) => string,
  version: (value: unknown) => number,
) {
  if (op.kind === 'deadlineAlerts')
    return { method: 'GET' as const, path: `${base}/deadline-alerts` }
  const path = `${base}/${uuid(op.projectId)}/decisions/${uuid(op.noteId)}/delivery-check`

  if (op.kind === 'readDeliveryCheck') return { method: 'GET' as const, path }
  if (op.deliverables !== null && (!Array.isArray(op.deliverables) || op.deliverables.length !== 2))
    throw new Error('Choose two deliverables')

  return {
    method: 'PATCH' as const,
    path,
    body: {
      decisionVersion: version(op.decisionVersion),
      expectedId: op.expectedId === null ? null : uuid(op.expectedId),
      deliverables:
        op.deliverables?.map((item) => ({
          id: uuid(item.id),
          revision: version(item.revision),
        })) ?? null,
    },
  }
}

type Compared = 'verified' | 'divergent' | 'unverified'
export type DecisionEvidence = VersionRef & {
  title: string
  value?: string
  line?: number
  status: Compared
}
type CheckBase = { version: number; canManage: boolean; checkId: string | null }
export type DecisionCheck = CheckBase &
  (
    | { status: 'off' | 'changed' }
    | {
        status: Compared
        expected: string
        expectedTimeZone?: string
        items: (DecisionEvidence | null)[]
        checkedAt: string
        approvedAt: string
        audience: 'private' | 'members' | 'team'
      }
  )

export type DeadlineAlert = Extract<DecisionCheck, { expected: string }> & {
  projectId: string
  noteId: string
  projectName: string
}
