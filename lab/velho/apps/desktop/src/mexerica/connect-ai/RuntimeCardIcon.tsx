import { AgentProviderIcon } from '../../components/agent/panel/icons'

import type { RuntimeInstance } from '../../types/runtime'

/** The runtime list's icon of a runtime, the card's mark for a Connect your AI one. */
export function RuntimeCardIcon({
  instance,
}: {
  instance: Pick<RuntimeInstance, 'id' | 'provider'>
}) {
  return (
    <AgentProviderIcon
      provider={instance.provider}
      runtimeId={instance.id}
      className="h-5 w-5 text-secondary"
    />
  )
}
