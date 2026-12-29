export const DECISION_UI = 'berga-project-decisions'
export const DECISION_TOOL = 'berga_project_decision'
export const DECISION_ID = /^[a-f0-9-]{36}$/u

export type Deadline =
  { kind: 'date'; date: string } | { kind: 'instant'; instant: string; timeZone: string }
export type DecisionCondition =
  | { key: string; label: string; kind: 'text'; value: string }
  | { key: 'deadline'; label: string; kind: 'deadline'; value: Deadline }
export type Decision = {
  subject: string
  summary?: string
  responsible?: string
  conditions: DecisionCondition[]
  legacyText?: string
}
export type DecisionRevision = {
  version: number
  text: string
  decision?: Decision
  reason?: string
  authorId: string
  changedAt: string
  restoredFrom?: number
}
export type DecisionRef = { id: string; current: DecisionRevision }
export type DecisionLink = { projectId: string; decisionId: string; version: number }
export type DecisionProject = {
  id: string
  name: string
  audience: { visibility: 'private' | 'members' | 'team'; members: string[] }
}
export type DecisionDetail = DecisionRef & {
  project: DecisionProject
  canEdit: boolean
  history?: DecisionRevision[]
}
export type DecisionOperation =
  { action: 'set'; condition: DecisionCondition } | { action: 'keep' | 'remove'; key: string }
export type DecisionProposal = { subject: string; reason: string } & (
  | {
      action: 'edit'
      decisionId?: string
      summary?: string
      removeSummary?: true
      conditions: DecisionOperation[]
      responsible?: { action: 'set'; value: string } | { action: 'keep' | 'remove' }
    }
  | { action: 'restore'; decisionId: string; restoreVersion: number }
)
export type DecisionPreview = { project: DecisionProject } & (
  | { status: 'saved' | 'unchanged'; id: string; current: DecisionRevision }
  | {
      status: 'preview'
      id?: string
      before: DecisionRevision | null
      next: Decision
      reason: string
      omitted: string[]
      receipt: string
    }
)
export type DecisionRequest =
  | { kind: 'decisions'; projectId: string }
  | { kind: 'decision'; projectId: string; decisionId: string; history?: boolean }
  | { kind: 'decisionPreview'; projectId: string; proposal: DecisionProposal }
  | { kind: 'decisionConfirm'; projectId: string; proposal: DecisionProposal; receipt: string }
