// Workflows (MEP-1389): the Loops and Workflows Bot tools as one module, so the shared tool list
// wires both follow-up kinds in one place.
import { loopToolModule } from '@/mexerica/loops/tools'
import { oneTimeCheckToolModule } from '@/mexerica/scheduled-gate/once/tools'

import { workflowToolModule } from './tools'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export function followUpToolModule(): PreviewToolModule {
  const modules = [loopToolModule(), workflowToolModule(), oneTimeCheckToolModule()]

  return {
    definitions: modules.flatMap((module) => module.definitions),
    handlers: (ctx) => Object.assign({}, ...modules.map((module) => module.handlers(ctx))),
  }
}
