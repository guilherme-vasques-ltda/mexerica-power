import {
  runtimeVersionAtLeast,
  stableRuntimeVersion,
} from '@/lib/claude-code-preview/runtime-release'

import type { BotPresence } from '@/lib/agent/bot-presence'

/** The first version of each app that can explain a tool missing from a connected computer. */
const EXPLAINS_MISSING_TOOL = new Map([
  ['nuphos-desktop', '0.187.0'],
  ['nuphos-ios', '0.85.0'],
  ['nuphos-android', '1.60.0'],
])

/** An older app shows a reason it does not know as unfinished text, so it gets the one it has. */
export function presenceForApp<T extends { presence?: BotPresence }>(
  agents: T[],
  client: string | undefined,
): T[] {
  const [app = '', version] = client?.split('/') ?? []
  const floor = EXPLAINS_MISSING_TOOL.get(app)

  if (floor && stableRuntimeVersion(version) && runtimeVersionAtLeast(version, floor)) return agents

  return agents.map((agent) =>
    agent.presence?.state === 'offline' && agent.presence.reason === 'agent_unavailable'
      ? { ...agent, presence: { ...agent.presence, reason: 'computer_offline' } }
      : agent,
  )
}
