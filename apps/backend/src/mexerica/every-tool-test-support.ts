// The server's tools a test can build with no database.
import { CREDENTIALS_MCP_SURFACE } from '@/lib/claude-code-preview/credentials-mcp-surface'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { EXTRA_MODULES, previewAiSdkToolSets } from '@/lib/claude-code-preview/preview-tools'
import { toolModuleFromAiSdkTools } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { meetingToolModule } from '@/lib/claude-code-preview/preview-tools/meetings'
import { TOOL_DEFINITIONS } from '@/lib/mcp/protocol'

import { withBergaFullAccess } from './berga/full-access-test-support'
import { specialistTools } from './berga/tools'
import { createOriginalMcp } from './bot-bridge/mcp'
import { routineCatalogTools } from './bot-packages/routine-catalog'
import { calendlyActionDefinitions } from './calendly/action-tools'
import { calendlyToolDefinitions } from './calendly/tools'
import { calendarToolDefinitions } from './google-calendar/tools'
import { linearToolDefinitions } from './linear/tool-definitions'
import { DISCOVERY_SURFACE } from './mcp-discovery/budget'
import { tregToolModule } from './official-mcp/treg/tools'
import { ottoToolDefinitions } from './otto/tool-definitions'
import { todoistToolModule } from './todoist/tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: '64b000000000000000000001',
  teamId: '64b000000000000000000002',
  sessionId: 'session',
  locale: 'en',
}

export type Listed = { name: string; inputSchema?: Record<string, unknown> }

async function bridgeTools() {
  const serve = createOriginalMcp(() => ({}) as never)
  const response = await serve(
    new Request('https://bridge.test/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${'a'.repeat(43)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
  )

  return ((await response.json()) as { result: { tools: Listed[] } }).result.tools
}

/** Every tool this suite can build with no database, plus the written-by-hand ones behind a switch. */
export async function everyTool() {
  const enabled = { enabled: () => true } as never
  const modules = await Promise.allSettled([
    ...EXTRA_MODULES.map((build) => build(ctx)),
    tregToolModule(ctx, { accounts: async () => [{ providerId: 'treg' }] as never }),
  ])
  const sets = Object.values(await previewAiSdkToolSets(ctx)).map((set) =>
    toolModuleFromAiSdkTools(set),
  )
  const leader = await withBergaFullAccess(false, () =>
    nuphosToolsMcp({ ...ctx, bergaRole: 'leader' }),
  )

  return [
    ...leader.surface.toolDefinitions,
    ...CREDENTIALS_MCP_SURFACE.toolDefinitions,
    ...DISCOVERY_SURFACE.toolDefinitions,
    ...TOOL_DEFINITIONS,
    ...calendarToolDefinitions,
    ...calendlyToolDefinitions,
    ...calendlyActionDefinitions,
    ...linearToolDefinitions,
    ...ottoToolDefinitions,
    ...(await bridgeTools()),
    ...[
      ...modules.flatMap((module) => (module.status === 'fulfilled' ? [module.value] : [])),
      ...sets,
      ...specialistTools(),
      meetingToolModule(undefined, { forceEnable: true }),
      routineCatalogTools(async () => ({ content: [] })),
      todoistToolModule(enabled),
    ].flatMap((module) => module.definitions),
  ] as Listed[]
}
