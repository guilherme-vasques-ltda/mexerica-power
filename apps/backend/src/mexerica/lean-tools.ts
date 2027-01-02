// OpenCode, Codex and Pi send the full schema of every MCP tool on each model call, some 45k
// tokens for the `nuphos-tools` surface alone. They get the tools most turns use declared as
// they are, and the rest behind the dispatcher Antigravity already uses: their names stay in
// its enum, so every tool can still be found and run.
import { config } from '@/config'
import { dispatcherModule } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { toolError } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'
import { BERGA_ALWAYS_LOADED, alwaysLoaded } from '@/mexerica/berga/always-loaded'
import { leaderTools } from '@/mexerica/berga/tools'
import { noWikiHere, wikiGone } from '@/mexerica/drive/tool-copy'
import { misfit } from '@/mexerica/dispatched-tool/arguments'
import { CHECK_ITEMS_TOOL } from '@/mexerica/item-jobs/tool-name'
import { NO_NEWS_TOOL } from '@/mexerica/news-only/tool-name'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export const LEAN_TOOLS_RUNTIMES: ReadonlySet<string> = new Set(['opencode', 'codex', 'pi'])

/** Codex is lean only while MEXERICA_LEAN_TOOLS_CODEX is on; off, it declares every tool. */
export function isLeanRuntime(agentRuntime?: string) {
  if (!agentRuntime || !LEAN_TOOLS_RUNTIMES.has(agentRuntime)) return false

  return agentRuntime !== 'codex' || config.mexericaLeanToolsCodex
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
  'berga_email_follow_up',
  CHECK_ITEMS_TOOL,
  NO_NEWS_TOOL,
])

const DESCRIPTION =
  "Runs this conversation's tools that are not declared on their own. The `tool` enum lists " +
  "all of them. Pass `tool` alone to read that tool's description and input schema, then call " +
  'again with the same `tool` and its `arguments` to run it. Never guess arguments: read the ' +
  "tool's schema before its first run. When the instructions name a tool you do not see " +
  'declared, it is reached through here.'

const nameOf = (definition: unknown) => (definition as { name?: unknown }).name
const SCREEN_TOOLS = new Set([
  'skyberga_show',
  'skyberga_act',
  'skyberga_steps',
  'skyberga_ink',
  'chrome_extension',
  'device_app',
])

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

/** Berga's coordination tools marked for Claude Code to load from the first call (MEP-1020). */
function bergaUpFront(module: PreviewToolModule): PreviewToolModule {
  return {
    ...module,
    definitions: module.definitions.map((entry) =>
      BERGA_ALWAYS_LOADED.has(String(nameOf(entry))) ? alwaysLoaded(entry as object) : entry,
    ),
  }
}

/** What a dispatched call did, by tool name only: never its arguments or who made it. */
function observed(deferred: PreviewToolModule[], agentRuntime: string): PreviewToolModule {
  const dispatcher = dispatcherModule(deferred)
  const byName = new Map(
    deferred
      .flatMap((module) => [...module.definitions] as { name: string; inputSchema?: unknown }[])
      .map((entry) => [entry.name, entry]),
  )
  const listed = new Set(byName.keys())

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
            const gone = tool ? undefined : (wikiGone(args.tool) ?? noWikiHere(args.query, listed))

            if (gone) return toolError(gone)
            const wrong =
              step === 'run' && tool ? misfit(byName.get(tool)!, args.arguments) : undefined

            return wrong ? toolError(wrong) : handler(args)
          },
        ]),
      ),
  }
}

/** The modules as a lean runtime should declare them; any other runtime gets them unchanged. */
export function leanToolModules(
  modules: PreviewToolModule[],
  agentRuntime?: string,
  berga = false,
  epoch = LEAN_TOOLS_EPOCH,
  skyberga = false,
): PreviewToolModule[] {
  const screen =
    skyberga &&
    !berga &&
    (agentRuntime !== 'codex' || isLeanRuntime(agentRuntime)) &&
    modules.some((m) => m.definitions.some((d) => nameOf(d) === 'skyberga_steps'))

  if (!berga && !screen && !isLeanRuntime(agentRuntime)) return modules
  const eager = screen ? SCREEN_TOOLS : berga ? bergaEagerTools() : EAGER_TOOLS
  const deferred = modules.map((module) => only(module, (name) => !eager.has(String(name))))

  if (deferred.every((module) => module.definitions.length === 0)) return modules
  const dispatcher = observed(deferred, agentRuntime ?? (screen ? 'skyberga' : 'berga'))
  const [definition] = dispatcher.definitions as [Record<string, unknown>]
  const lean = { ...definition, description: DESCRIPTION, _meta: { 'mexerica/epoch': epoch } }

  return [
    ...modules.map((module) => {
      const kept = only(module, (name) => eager.has(String(name)))

      return berga ? bergaUpFront(kept) : kept
    }),
    { ...dispatcher, definitions: [berga ? alwaysLoaded(lean) : lean] },
  ]
}
