import { CREDENTIALS_MCP_SURFACE } from '@/lib/claude-code-preview/credentials-mcp-surface'
import { nuphosToolsMcp, nuphosToolsSurface } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { declarationBytes } from '@/lib/mcp/declaration-budget'

import type { McpToolDeclaration } from '@/lib/mcp/declaration-budget'
import type { McpSurface } from '@/lib/mcp/protocol'

function budgetSurface({ toolDefinitions, instructions }: McpSurface) {
  return declarationBytes(toolDefinitions as readonly McpToolDeclaration[], instructions)
}

export async function catalogCoreBytes(
  audience: Parameters<typeof resolvePreviewToolContext>[0],
): Promise<number | undefined> {
  const ctx = await resolvePreviewToolContext(audience)

  if (ctx.agentRuntime !== 'antigravity' || ctx.bergaRole) return
  const resolved = await nuphosToolsMcp({ ...ctx, blockCodingPlugins: false })
  const initialize = nuphosToolsSurface([], ctx.agentRuntime)

  return (
    budgetSurface(CREDENTIALS_MCP_SURFACE) +
    budgetSurface({ ...resolved.surface, instructions: initialize.instructions })
  )
}
