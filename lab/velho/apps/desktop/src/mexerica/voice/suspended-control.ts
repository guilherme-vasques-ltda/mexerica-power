import { saveBypass } from '../../components/agent/panel/sessionBypass.ts'

import type { VoiceSuspension } from './voice-mark.ts'

type Control = { active: boolean | undefined; onSelect: (bypass: boolean) => void }

/**
 * The mode control of a suspended conversation: shown as the person set it (on), so it can really
 * be turned off. Only what is shown changes: the mode in effect, which the panel keeps, stays off.
 */
export function suspendedControl(
  control: Control | undefined,
  sessionId: string | undefined,
  suspension: VoiceSuspension | undefined,
): Control | undefined {
  if (!control || !sessionId || !suspension) return control

  return {
    active: true,
    onSelect: (bypass) => {
      if (!bypass) saveBypass(sessionId, false, { failed: () => undefined })
    },
  }
}
