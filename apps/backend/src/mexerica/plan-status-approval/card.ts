import type { AutomationOffer } from '@/mexerica/automation-permissions/decide'
import type { ToolRisk } from '@/mexerica/outside-signals/tool-declaration'
import type { PaymentDetails } from '@/mexerica/payment-card/details'
import type { PaymentMark } from '@/mexerica/payment-card/mark'

/** What the server keeps of a card. Never the command nor its inputs. */
export type CardRecord = { toolName: string; chatClosable: boolean; payment?: PaymentMark }

/** What Mexerica adds to a call on its approval card. */
export type CardExtras = {
  risk?: ToolRisk
  /** The durations the owner may pick for a plan-progress read. */
  planStatus?: unknown
  /** What the owner may allow this automation for good, from this very card (MEP-1790). */
  automation?: AutomationOffer
  /** What the call pays, read from the call itself. */
  payment?: PaymentDetails
}
