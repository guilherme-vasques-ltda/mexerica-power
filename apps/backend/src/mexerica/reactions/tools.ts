// The bot gets message_react only when reactions are on for the person driving the turn.
// The module is dropped whole, handler included, so the tool cannot be called by name.
import { botReactionMode } from './settings'

import type { ReactionSettingsDeps } from './settings'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

export const REACT_TOOL = 'message_react'

const declares = (module: PreviewToolModule, name: string) =>
  module.definitions.some((definition) => (definition as { name?: unknown }).name === name)

export async function withReactionTools(
  modules: PreviewToolModule[],
  ctx: Pick<PreviewToolContext, 'userId'>,
  deps?: ReactionSettingsDeps,
): Promise<PreviewToolModule[]> {
  if ((await botReactionMode(ctx.userId, deps)) === 'on') return modules

  return modules.filter((module) => !declares(module, REACT_TOOL))
}
