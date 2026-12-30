export type WorkflowCorrection =
  { state: 'available' } | { state: 'applied'; by: string; at: string }

export type CorrectionAction =
  | { action: 'rehearse' | 'apply'; revision: number; runId: string }
  | { action: 'restore'; revision: number }

export type CorrectionExample = { before: string; after: string }
export type CorrectionPreview = { normal: CorrectionExample; duplicate: CorrectionExample }

export const SALES_CORRECTION_INPUT_LIMIT = 400
