// Mexerica (MEP-901): lib/agent/db hands closed and reopened decisions to the Slack card code
// through these hooks, so it does not import that code (and, through it, the Slack API and models).
import type { reconcileSlackDecisionCards } from './slack-decision-reconcile'
import type { refreshSingleSlackDecisionCard } from './slack-decision-refresh'

export type SlackDecisionCardHooks = {
  reconcile: typeof reconcileSlackDecisionCards
  refresh: typeof refreshSingleSlackDecisionCard
}

let hooks: SlackDecisionCardHooks | undefined

export function setSlackDecisionCardHooks(next: SlackDecisionCardHooks): void {
  hooks = next
}

/** The registered hooks; throws when the boot wiring never ran, so a missed card update is logged. */
export function slackDecisionCardHooks(): SlackDecisionCardHooks {
  if (!hooks) throw new Error('Slack decision card hooks are not registered')

  return hooks
}
