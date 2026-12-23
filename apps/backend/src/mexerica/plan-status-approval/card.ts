import type { AutomationOffer } from '@/mexerica/automation-permissions/decide'
import type { ToolRisk } from '@/mexerica/outside-signals/tool-declaration'

/** What Mexerica adds to a call on its approval card. */
export type CardExtras = {
  risk?: ToolRisk
  /** The durations the owner may pick for a plan-progress read. */
  planStatus?: unknown
  /** What the owner may allow this automation for good, from this very card (MEP-1790). */
  automation?: AutomationOffer
}
