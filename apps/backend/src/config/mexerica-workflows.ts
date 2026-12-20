import { bool } from './env'

/** Workflows: durable multi-stage runs. On unless set off. */
export function mexericaWorkflowsEnabled(): boolean {
  return bool('MEXERICA_WORKFLOWS', true)
}
