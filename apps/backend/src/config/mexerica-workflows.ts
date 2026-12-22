import { bool } from './env'

/** Workflows: durable multi-stage runs. On unless set off. */
export function mexericaWorkflowsEnabled(): boolean {
  return bool('MEXERICA_WORKFLOWS', true)
}

/** Workflows that turn a stopped automation back on after its owner approves. On unless set off. */
export function mexericaWorkflowRepairsEnabled(): boolean {
  return bool('MEXERICA_WORKFLOW_REPAIRS', true)
}
