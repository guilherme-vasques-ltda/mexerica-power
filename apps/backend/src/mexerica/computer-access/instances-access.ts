// Standing-access instances request (MEP-393), next to the tunnel it rides.
import { invalid, requestInstances } from '@/lib/agent/devices/local-runtime/instances'

import type { Target } from '@/lib/agent/devices/local-runtime/instances'

export type ComputerAccessSwitches = { screen?: boolean; apps?: boolean; terminal?: boolean }

/** Turns the computer's standing agent access on or off; it answers as it now is. */
export async function setLocalComputerAccess(
  target: Target,
  access: ComputerAccessSwitches,
  options?: { timeoutMs?: number },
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
