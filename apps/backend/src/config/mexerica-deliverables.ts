import { bool } from './env'

/** A project's deliverables on the server (MEP-1296). On unless set off; off, the routes answer 404. */
export function mexericaProjectDeliverablesEnabled(): boolean {
  return bool('MEXERICA_PROJECT_DELIVERABLES', true)
}

/** Comments held by a passage of a deliverable (MEP-1306). On unless set off; off, their routes
 *  answer 404, the Bot's tool has no comment actions and the apps hide them. */
export function mexericaDeliverableCommentsEnabled(): boolean {
  return bool('MEXERICA_DELIVERABLE_COMMENTS', true)
}

export function mexericaDeliverableApprovalsEnabled(): boolean {
  return bool('MEXERICA_DELIVERABLE_APPROVALS', true)
}
