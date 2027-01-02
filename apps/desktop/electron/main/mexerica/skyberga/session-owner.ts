// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  PlanningAi,
  PlanningPreference,
} from '../../../../../../packages/skyberga/src/planning-ai.ts'
import type { SessionOwner } from './session-controller.ts'

export type Binding = SessionOwner & { teamId: string; planningAi?: PlanningAi }

export function matches(owner: SessionOwner, other: SessionOwner | null) {
  return (
    !!other &&
    owner.userId === other.userId &&
    owner.deviceId === other.deviceId &&
    owner.conversationId === other.conversationId
  )
}

export function planningSettings(
  active: () => Binding | null,
  preference: () => PlanningPreference,
) {
  return (owner: SessionOwner) => {
    const binding = active()

    if (!binding?.planningAi || !matches(owner, binding)) return

    return { preference: preference(), effective: binding.planningAi }
  }
}
