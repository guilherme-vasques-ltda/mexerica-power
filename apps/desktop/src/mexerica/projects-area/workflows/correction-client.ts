import { ProjectBridgeError, projectRequest } from '../project-bridge.ts'

import type { CorrectionAction, CorrectionPreview, WorkflowCorrection } from './model.ts'

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

export function parseWorkflowCorrection(value: unknown): WorkflowCorrection | undefined {
  const raw = record(value)

  if (raw?.state === 'available') return { state: 'available' }
  if (
    raw?.state === 'applied' &&
    typeof raw.by === 'string' &&
    raw.by.trim().length > 0 &&
    typeof raw.at === 'string' &&
    Number.isFinite(Date.parse(raw.at))
  )
    return { state: 'applied', by: raw.by, at: raw.at }

  return undefined
}

function correctionRequest(
  teamId: string,
  projectId: string,
  workflowId: string,
  action: CorrectionAction,
) {
  return projectRequest(teamId, { kind: 'workflowCorrection', projectId, workflowId, ...action })
}

function parseExample(value: unknown) {
  const row = record(value)

  return typeof row?.before === 'string' && typeof row.after === 'string'
    ? { before: row.before, after: row.after }
    : undefined
}

export async function rehearseSalesCorrection(
  teamId: string,
  projectId: string,
  workflowId: string,
  revision: number,
  runId: string,
): Promise<CorrectionPreview> {
  const raw = record(
    await correctionRequest(teamId, projectId, workflowId, { action: 'rehearse', revision, runId }),
  )
  const normal = parseExample(raw?.normal)
  const duplicate = parseExample(raw?.duplicate)

  // The two examples are fixed and must agree on the clean table.
  if (
    !normal ||
    !duplicate ||
    !normal.before.startsWith('produto,quantidade\n') ||
    normal.before !== normal.after ||
    duplicate.after !== normal.after ||
    duplicate.before !== `produto,quantidade\n${normal.before}`
  )
    throw new ProjectBridgeError('Unexpected correction rehearsal', 0)

  return { normal, duplicate }
}

export async function updateSalesCorrection(
  teamId: string,
  projectId: string,
  workflowId: string,
  action: CorrectionAction,
): Promise<number> {
  const raw = record(await correctionRequest(teamId, projectId, workflowId, action))
  const revision = raw?.revision

  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision <= action.revision
  )
    throw new ProjectBridgeError('Unexpected correction version', 0)

  return revision
}

export const isInvalidSalesInput = (error: unknown) =>
  error instanceof ProjectBridgeError && error.code === 'invalid_sales_input'
