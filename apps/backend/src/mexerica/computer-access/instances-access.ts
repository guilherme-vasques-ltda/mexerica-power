// Standing-access instances request (MEP-393), next to the tunnel it rides.
import { invalid, requestInstances } from '@/lib/agent/devices/local-runtime/instances'

import type { Target } from '@/lib/agent/devices/local-runtime/instances'

export type ComputerAccessSwitches = { screen?: boolean; apps?: boolean; terminal?: boolean }
/**
 * `paused: true` pauses every bot there (MEP-1077). `paused: false` asks the owner's own computer
 * to resume (MEP-1241); it resumes only with "resume from the phone" on, and an app before either
 * ignores the field.
 */
export type ComputerAccessRequest = ComputerAccessSwitches & { paused?: boolean }

/** Turns the computer's standing agent access on or off; it answers as it now is. */
export async function setLocalComputerAccess(
  target: Target,
  access: ComputerAccessRequest,
  options?: Parameters<typeof requestInstances>[2],
): Promise<{ screen: boolean; apps: boolean; terminal: boolean }> {
  const answer = await requestInstances(
    target,
    { method: 'computerAccess', ...access },
    options ?? {},
  )
  const got = (
    answer as { computerAccess?: { screen?: boolean; apps?: boolean; terminal?: boolean } }
  ).computerAccess

  if (!got) throw invalid()

  return { screen: got.screen === true, apps: got.apps === true, terminal: got.terminal === true }
}
