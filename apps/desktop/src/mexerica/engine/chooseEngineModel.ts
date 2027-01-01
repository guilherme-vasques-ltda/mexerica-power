// The owner's choice of a built-in AI's model for an Agent whose own model is gone.
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { heldEnginePick } from '../chat/pendingEnginePick'

import type { RuntimeInstance } from '../../types/runtime'

export async function chooseEngineModel({
  teamId,
  sessionId,
  from,
  target,
}: {
  teamId: string
  sessionId: string
  from: string
  target: RuntimeInstance
}) {
  const held = heldEnginePick(sessionId)
  const model =
    (held?.runtimeId === target.id ? held.picks.model : undefined) ?? target.local?.engine?.model

  try {
    await window.api.engineChange({
      teamId,
      sessionId,
      fromRuntimeId: from,
      runtimeId: target.id,
      model,
    })
    void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
  } catch (error) {
    toast.apiError(t('Could not switch engines'), error, {
      fallback: t('Finish active tasks, approvals and routines before switching.'),
    })
  } finally {
    window.dispatchEvent(new Event('nuphos:conversation-runtime-moved'))
  }
}
