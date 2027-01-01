// The corrections a deliverable still needs (MEP-2646): the operations and the requests they make.
type Place = { projectId: string; deliverableId: string }

export type DeliverableCorrectionOperation =
  | { kind: 'openCorrections'; projectId: string }
  | ({ kind: 'corrections' } & Place)
  | ({ kind: 'reportCorrection'; id: string; text?: string; commentId?: string } & Place)
  | ({ kind: 'suggestCorrection'; correctionId: string; revision: number } & Place)
  | ({
      kind: 'confirmCorrection'
      correctionId: string
      revision: number
      expectedSequence: number
    } & Place)
  | ({ kind: 'reopenCorrection'; correctionId: string; expectedSequence: number } & Place)

export const CORRECTION_TEXT = 2_000

export const CORRECTION_OPERATION_KINDS = [
  'openCorrections',
  'corrections',
  'reportCorrection',
  'suggestCorrection',
  'confirmCorrection',
  'reopenCorrection',
] as const

const KINDS = new Set<unknown>(CORRECTION_OPERATION_KINDS)

export const isCorrectionOperation = (op: {
  kind?: unknown
}): op is DeliverableCorrectionOperation => KINDS.has(op.kind)

function textValue(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''

  if (!text || text.length > CORRECTION_TEXT) throw new Error('Invalid correction')

  return text
}

/** The request for one correction operation, under the deliverables routes at `base`. */
export function correctionRequest(
  base: string,
  op: DeliverableCorrectionOperation,
  uuid: (value: unknown) => string,
  count: (value: unknown) => number,
): { method: 'GET' | 'POST'; path: string; body?: unknown } {
  const project = `${base}/${uuid(op.projectId)}`

  if (op.kind === 'openCorrections') return { method: 'GET', path: `${project}/corrections` }
  const all = `${project}/${uuid(op.deliverableId)}/corrections`

  switch (op.kind) {
    case 'corrections':
      return { method: 'GET', path: all }
    case 'reportCorrection':
      return {
        method: 'POST',
        path: all,
        body: {
          id: uuid(op.id),
          ...(op.commentId === undefined
            ? { text: textValue(op.text) }
            : { commentId: uuid(op.commentId) }),
        },
      }
    case 'suggestCorrection':
      return {
        method: 'POST',
        path: `${all}/${uuid(op.correctionId)}/candidate`,
        body: { revision: count(op.revision) },
      }
    case 'confirmCorrection':
      return {
        method: 'POST',
        path: `${all}/${uuid(op.correctionId)}/confirm`,
        body: { revision: count(op.revision), expectedSequence: count(op.expectedSequence) },
      }
    case 'reopenCorrection':
      return {
        method: 'POST',
        path: `${all}/${uuid(op.correctionId)}/reopen`,
        body: { expectedSequence: count(op.expectedSequence) },
      }
  }
}
