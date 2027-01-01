import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'

import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'

/** Moves to the session just opened the settings saved after it read the ones it started with. */
export async function keepPickMadeWhileOpening(
  sessionId: string,
  teamId: string,
  startedWith: RuntimeDefaults | undefined,
): Promise<void> {
  const saved = (
    await agentConversations().findOne(
      { sessionId, teamId },
      { projection: { initialSessionConfig: 1 } },
    )
  )?.initialSessionConfig
  const late = Object.entries(saved ?? {}).filter(
    ([kind, value]) => value && value !== startedWith?.[kind as keyof RuntimeDefaults],
  )

  if (late.length)
    await updateConversationSettings(
      { sessionId, teamId },
      {
        $set: Object.fromEntries(
          late.map(([kind, value]) => [`claudeCodePreview.pendingSessionConfig.${kind}`, value]),
        ),
      },
      { actorId: 'system', via: 'session_start' },
    )
}
