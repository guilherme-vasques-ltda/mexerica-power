import { requirePathId } from '../atlas/request-path.ts'

import { callJson, teamQuery } from './http.ts'

export type PlanCommandStatus = 'pending' | 'running' | 'done' | 'failed'
export type PlanLifecycleStatus =
  'proposed' | 'approved' | 'rejected' | 'executing' | 'completed' | 'failed' | 'cancelled'

export type PlanCommand = {
  command: string
  description?: string
  status: PlanCommandStatus
  stdout?: string
  stderr?: string
  exitCode?: number
  executedBy?: 'agent'
}

export type PlanJob = {
  title: string
  description?: string
  commands?: PlanCommand[]
}

export type PlanStep = {
  title: string
  description?: string
  jobs: PlanJob[]
}

export type PlanDecision = {
  label: string
  value: string
}

export type PlanApprovalRequirement = {
  requesterApprovalRequired: boolean
  minimumOtherApprovals: number
  policySource: 'legacy-default' | 'team-policy'
  policyVersion: number
}

export type PlanApproval = {
  userId: string
  role: 'requester' | 'other'
  policyVersion: number
  approvedAt: string
}

export type PlanApprovalProgress = {
  requesterApproved: boolean
  requesterApprovalRequired: boolean
  otherApprovals: number
  minimumOtherApprovals: number
  satisfied: boolean
}

export type Plan = {
  id: string
  teamId?: string
  createdBy: string
  number: number
  title: string
  overview?: string
  decisions?: PlanDecision[]
  steps: PlanStep[]
  costSummary: string
  costOneTime?: string
  costMonthly?: string
  costSavings?: string
  riskWorstCase: string
  riskMitigations: string[]
  status: PlanLifecycleStatus
  agentRunnable: boolean
  agentRunnableReason?: string
  approvalRequirement: PlanApprovalRequirement
  approvals: PlanApproval[]
  approvalProgress: PlanApprovalProgress
  approvedBy?: string
  approvedAt?: string
  executionStartedAt?: string
  executionFinishedAt?: string
  executionError?: string
  rejectedBy?: string
  rejectedAt?: string
  createdAt: string
  updatedAt: string
}

export async function getPlan(planId: string, teamId?: string): Promise<Plan> {
  return callJson<Plan>(
    'GET',
    `/agent/plans/${requirePathId(planId, 'planId')}${teamQuery(teamId)}`,
  )
}
