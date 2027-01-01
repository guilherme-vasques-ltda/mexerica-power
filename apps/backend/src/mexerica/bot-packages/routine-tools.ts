import { routineCatalogTools } from './routine-catalog'
import { routineWebModule } from './routine-web'
import { selectTools } from './select-tools'
import { botPackageToolModule } from './tools'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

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
    await routineWebModule(ctx),
    ...(ctx.routineCatalog ? [routineCatalogTools(ctx.routineCatalog)] : []),
  ]
}
