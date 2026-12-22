import { BadgeCheck, Check, Circle, CircleCheck, CircleDashed, CircleMinus } from 'lucide-react'

import type { PlanStatus } from './plan'

export const PLAN_ICONS = {
  completed: { Icon: CircleCheck, className: 'text-status-success' },
  in_progress: { Icon: CircleDashed, className: 'text-action-primary' },
  pending: { Icon: Circle, className: 'text-tertiary' },
  dropped: { Icon: CircleMinus, className: 'text-tertiary' },
} satisfies Record<PlanStatus, unknown>

/** A finished step in the Work section: a light tick for the Bot's word, a full seal for the app's. */
export const VOUCHER_ICONS = {
  app: { Icon: BadgeCheck, className: 'text-status-success' },
  bot: { Icon: Check, className: 'text-tertiary' },
}
