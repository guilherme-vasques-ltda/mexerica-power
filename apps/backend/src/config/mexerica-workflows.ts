import { bool } from './env'

/** Workflows: durable multi-stage runs. On unless set off. */
export function mexericaWorkflowsEnabled(): boolean {
  return bool('MEXERICA_WORKFLOWS', true)
}

/** Workflows that turn a stopped automation back on after its owner approves. On unless set off. */
export function mexericaWorkflowRepairsEnabled(): boolean {
  return bool('MEXERICA_WORKFLOW_REPAIRS', true)
}

/** Tool-free suggestions when drafting an automation in Calendar. */
export function automationDraftEnabled(): boolean {
  return bool('MEXERICA_AUTOMATION_DRAFT', true)
}

/** Disable new sales rules without silently bypassing one already applied. */
export function mexericaWorkflowCorrectionsEnabled(): boolean {
  return bool('MEXERICA_WORKFLOW_CORRECTIONS', true)
}
