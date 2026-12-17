// OpenCode and Codex send the full schema of every MCP tool on each model call, some 27k
// tokens for the `nuphos-tools` surface alone. They get the tools most turns use declared as
// they are, and the rest behind the dispatcher Antigravity already uses: their names stay in
// its enum, so every tool can still be found and run.
import { config } from '@/config'
import { dispatcherModule } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { logEvent } from '@/lib/observability'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export const LEAN_TOOLS_RUNTIMES: ReadonlySet<string> = new Set(['opencode', 'codex'])

/** Codex is lean only while MEXERICA_LEAN_TOOLS_CODEX is on; off, it declares every tool. */
export function isLeanRuntime(agentRuntime?: string, codex = config.mexericaLeanToolsCodex) {
  if (!agentRuntime || !LEAN_TOOLS_RUNTIMES.has(agentRuntime)) return false

  return agentRuntime !== 'codex' || codex
}

/**
 * Part of the tools' hash on a lean runtime: raising it respawns each of its agents at its
 * next turn, so none keeps a permission it was given under an earlier surface.
 */
export const LEAN_TOOLS_EPOCH = 2

/** Declared in full: the tools the surface's instructions send most turns to. */
export const EAGER_TOOLS: ReadonlySet<string> = new Set([
  'request_user_decision',
  'todos',
  'save_memory',
  'memory_get',
  'render_artifact',
  'create_thread',
])

const DESCRIPTION =
  "Runs this conversation's tools that are not declared on their own. The `tool` enum lists " +
  "all of them. Pass `tool` alone to read that tool's description and input schema, then call " +
  'again with the same `tool` and its `arguments` to run it. When the instructions name a tool ' +
  'you do not see declared, it is reached through here.'

const nameOf = (definition: unknown) => (definition as { name?: unknown }).name

function only(module: PreviewToolModule, keep: (name: unknown) => boolean): PreviewToolModule {
  return { ...module, definitions: module.definitions.filter((entry) => keep(nameOf(entry))) }
}

/** What a dispatched call did, by tool name only: never its arguments or who made it. */
function observed(dispatcher: PreviewToolModule, agentRuntime: string): PreviewToolModule {
  const [definition] = dispatcher.definitions as [{ inputSchema: unknown }]
  const listed = new Set(
    (definition.inputSchema as { properties: { tool: { enum: string[] } } }).properties.tool.enum,
  )

  return {
    ...dispatcher,
    handlers: (ctx) =>
      Object.fromEntries(
        Object.entries(dispatcher.handlers(ctx)).map(([name, handler]) => [
          name,
          async (args: Record<string, unknown>) => {
            const tool = typeof args.tool === 'string' && listed.has(args.tool) ? args.tool : null
            let step = 'run'

            if (args.tool === undefined) step = 'search'
            else if (args.arguments === undefined) step = 'describe'
            logEvent('info', 'mexerica.lean_tools.dispatched', {
              runtime: agentRuntime,
              step,
              tool: tool ?? 'unlisted',
            })

            return handler(args)
          },
        ]),
      ),
  }
}

/** The modules as a lean runtime should declare them; any other runtime gets them unchanged. */
export function leanToolModules(
  modules: PreviewToolModule[],
  agentRuntime?: string,
  epoch = LEAN_TOOLS_EPOCH,
  codex = config.mexericaLeanToolsCodex,
): PreviewToolModule[] {
  if (!agentRuntime || !isLeanRuntime(agentRuntime, codex)) return modules
  const deferred = modules.map((module) => only(module, (name) => !EAGER_TOOLS.has(String(name))))

  if (deferred.every((module) => module.definitions.length === 0)) return modules
  const dispatcher = observed(dispatcherModule(deferred), agentRuntime)
  const [definition] = dispatcher.definitions as [Record<string, unknown>]

  return [
    ...modules.map((module) => only(module, (name) => EAGER_TOOLS.has(String(name)))),
    {
      ...dispatcher,
      definitions: [
        { ...definition, description: DESCRIPTION, _meta: { 'mexerica/epoch': epoch } },
      ],
    },
  ]
}
