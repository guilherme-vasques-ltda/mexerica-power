// Mexerica (MEP-901): the boot wiring behind slack-decision-hooks.ts.
import { setSlackDecisionCardHooks } from './slack-decision-hooks'
import { reconcileSlackDecisionCards } from './slack-decision-reconcile'
import { refreshSingleSlackDecisionCard } from './slack-decision-refresh'

export function registerSlackDecisionCardHooks(): void {
  setSlackDecisionCardHooks({
    reconcile: reconcileSlackDecisionCards,
    refresh: refreshSingleSlackDecisionCard,
  })
}
