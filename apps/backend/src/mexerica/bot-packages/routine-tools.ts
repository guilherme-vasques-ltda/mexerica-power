import { webSearchToolModule } from '@/mexerica/websearch/tools'

import { routineCatalogTools } from './routine-catalog'
import { routineSearchEngine, routineWebTools } from './routine-search'
import { botPackageToolModule } from './tools'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

function selectTools(module: PreviewToolModule, names: string[]): PreviewToolModule {
  return {
    definitions: module.definitions.filter(
      (tool) =>
        typeof tool === 'object' &&
        tool !== null &&
        'name' in tool &&
        typeof tool.name === 'string' &&
        names.includes(tool.name),
    ),
    handlers: (ctx) =>
      Object.fromEntries(
        Object.entries(module.handlers(ctx)).filter(([name]) => names.includes(name)),
      ),
  }
}

export async function packageRoutineTools(ctx: PreviewToolContext): Promise<PreviewToolModule[]> {
  if (
    !ctx.packageRoutine ||
    !ctx.turnKey ||
    ctx.callerTurnKey !== ctx.turnKey ||
    ctx.callerTurnOrigin !== 'trigger' ||
    ctx.userId !== (ctx.conversationOwnerUserId ?? ctx.userId)
  )
    return []

  return [
    selectTools(await botPackageToolModule(ctx), ['read_bot_package']),
    selectTools(webSearchToolModule(ctx, { engine: routineSearchEngine(ctx) }), routineWebTools()),
    ...(ctx.routineCatalog ? [routineCatalogTools(ctx.routineCatalog)] : []),
  ]
}
