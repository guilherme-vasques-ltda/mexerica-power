import { bool, optionalList } from './env'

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

/** A person's shortcuts to deliverables in their Drive (MEP-2645). On unless set off; the pilot
 *  list, when not empty, keeps it to those team ids. Off, the shortcuts stay saved and hidden. */
export function mexericaDeliverableShortcutsConfig() {
  return {
    enabled: bool('MEXERICA_DELIVERABLE_SHORTCUTS', true),
    pilot: new Set(optionalList('MEXERICA_DELIVERABLE_SHORTCUTS_PILOT')),
  }
}

/** Corrections a deliverable still needs, confirmed by a person on one version (MEP-2646). On
 *  unless set off, with the same kind of pilot list. Off, what was reported stays saved and hidden. */
export function mexericaDeliverableCorrectionsConfig() {
  return {
    enabled: bool('MEXERICA_DELIVERABLE_CORRECTIONS', true),
    pilot: new Set(optionalList('MEXERICA_DELIVERABLE_CORRECTIONS_PILOT')),
  }
}
