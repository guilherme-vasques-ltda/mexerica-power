// Berga's two modes (MEP-983). With MEXERICA_BERGA_FULL_ACCESS on (the default), Berga gets what
// the person's own Bots get: their tools, connections, memory and approval cards, plus its own
// coordination tools. Off, it is the coordinator only, as before. Full Access stays off either way.
import { config } from '@/config'
import { isBot } from '@/lib/agent/db/access'

import { isBerga } from './marker'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export function bergaFullAccess(): boolean {
  return config.mexericaBergaFullAccess
}

/** Whether this conversation runs as the coordinator only: a Berga, with the switch off. */
export function coordinationOnlyFor(
  conversation: Parameters<typeof isBerga>[0] | boolean,
): boolean {
  const berga = typeof conversation === 'boolean' ? conversation : isBerga(conversation)

  return berga && !bergaFullAccess()
}

/** Whether this tool context is Berga's coordinator-only one. */
export function coordinatesOnly(role: PreviewToolContext['bergaRole']): boolean {
  return role === 'leader' && !bergaFullAccess()
}

/** What the person's Bot routes open as a Bot: one of their Bots, or their Berga with the switch on. */
export function botLike(conversation: Parameters<typeof isBot>[0] & Parameters<typeof isBerga>[0]) {
  return isBot(conversation) || (bergaFullAccess() && isBerga(conversation))
}
