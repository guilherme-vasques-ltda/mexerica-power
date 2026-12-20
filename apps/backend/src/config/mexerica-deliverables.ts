import { bool } from './env'

/** A project's deliverables on the server (MEP-1296). On unless set off; off, the routes answer 404. */
export function mexericaProjectDeliverablesEnabled(): boolean {
  return bool('MEXERICA_PROJECT_DELIVERABLES', true)
}
