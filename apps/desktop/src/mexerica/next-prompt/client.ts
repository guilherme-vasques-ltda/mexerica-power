import { canSetNextPromptGeneration } from '../../../shared/mexerica/next-prompt'

import type { NextPromptCapability } from '../../../shared/mexerica/next-prompt'

export async function updateNextPromptGeneration(
  scope: { sessionId: string; teamId: string; nextPrompt?: NextPromptCapability | null },
  generationEnabled: boolean,
  write = window.api?.agentSetNextPromptGeneration?.bind(window.api),
) {
  if (!canSetNextPromptGeneration(scope.nextPrompt) || !write) return null
  const result = await write(scope.sessionId, scope.teamId, generationEnabled)

  if (result?.version !== 1 || result.generationEnabled !== generationEnabled)
    throw new Error('Invalid next-prompt response')

  return result
}
