// OpenCode sends the full schema of every MCP tool on each model call, some 27k tokens for
// the `nuphos-tools` surface alone. It gets the tools most turns use declared as they are,
// and the rest behind the dispatcher Antigravity already uses: their names stay in its
// enum, so every tool can still be found and run.
import { dispatcherModule } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { leaderTools } from '@/mexerica/berga/tools'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export const LEAN_TOOLS_RUNTIMES: ReadonlySet<string> = new Set(['opencode'])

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

let bergaEager: ReadonlySet<string> | undefined

/** The Berga with full access carries every Bot tool, so on any runtime it declares only
 * these and its own coordination tools in full (MEP-983). */
function bergaEagerTools(): ReadonlySet<string> {
  bergaEager ??= new Set([
    ...EAGER_TOOLS,
    ...leaderTools().flatMap((module) => module.definitions.map((entry) => String(nameOf(entry)))),
  ])

  return bergaEager
}

/** The modules as a lean runtime should declare them; any other runtime gets them unchanged. */
export function leanToolModules(
  modules: PreviewToolModule[],
  agentRuntime?: string,
  berga = false,
  epoch = LEAN_TOOLS_EPOCH,
): PreviewToolModule[] {
  if (!berga && (!agentRuntime || !LEAN_TOOLS_RUNTIMES.has(agentRuntime))) return modules
  const eager = berga ? bergaEagerTools() : EAGER_TOOLS
  const deferred = modules.map((module) => only(module, (name) => !eager.has(String(name))))

  if (deferred.every((module) => module.definitions.length === 0)) return modules
  const dispatcher = dispatcherModule(deferred)
  const [definition] = dispatcher.definitions as [Record<string, unknown>]

  return [
    ...modules.map((module) => only(module, (name) => eager.has(String(name)))),
    {
      ...dispatcher,
      definitions: [
        { ...definition, description: DESCRIPTION, _meta: { 'mexerica/epoch': epoch } },
      ],
    },
  ]
}
