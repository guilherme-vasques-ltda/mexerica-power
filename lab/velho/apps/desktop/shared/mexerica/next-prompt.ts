export type NextPromptCapability = {
  version: 1
  generationEnabled: boolean
  canManageGeneration: boolean
  shared: boolean
  suggestionId: string | null
}

export type NextPromptGeneration = Pick<NextPromptCapability, 'version' | 'generationEnabled'>

export function canSetNextPromptGeneration(
  capability: NextPromptCapability | null | undefined,
): boolean {
  return capability?.version === 1 && Object.is(capability.canManageGeneration, true)
}
