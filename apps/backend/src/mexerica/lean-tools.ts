// OpenCode sends the full schema of every MCP tool on each model call, some 27k tokens for
// the `nuphos-tools` surface alone. It gets the tools most turns use declared as they are,
// and the rest behind the dispatcher Antigravity already uses: their names stay in its
// enum, so every tool can still be found and run.
import { dispatcherModule } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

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

/** The modules as a lean runtime should declare them; any other runtime gets them unchanged. */
export function leanToolModules(
  modules: PreviewToolModule[],
  agentRuntime?: string,
  epoch = LEAN_TOOLS_EPOCH,
): PreviewToolModule[] {
  if (!agentRuntime || !LEAN_TOOLS_RUNTIMES.has(agentRuntime)) return modules
  const deferred = modules.map((module) => only(module, (name) => !EAGER_TOOLS.has(String(name))))

  if (deferred.every((module) => module.definitions.length === 0)) return modules
  const dispatcher = dispatcherModule(deferred)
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
