import { describe, expect, test } from 'bun:test'

import { createTeamMemoryTools } from '@/lib/agent/memory-native/tools'
import { createTodoTools } from '@/lib/agent/todos'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { nuphosToolsSurface, toolsHash } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { toolModuleFromAiSdkTools } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { channelToolModule } from '@/lib/claude-code-preview/preview-tools/channels'
import { decisionToolModule } from '@/lib/claude-code-preview/preview-tools/decisions'
import { toolModulesForRuntime } from '@/lib/claude-code-preview/preview-tools/index'
import { kubeconfigToolModule } from '@/lib/claude-code-preview/preview-tools/kubeconfig'
import { threadToolModule } from '@/lib/claude-code-preview/preview-tools/threads'
import { toolResult } from '@/lib/mcp/protocol'

import { leaderTools } from './berga/tools'
import { EAGER_TOOLS, LEAN_TOOLS_EPOCH, leanToolModules } from './lean-tools'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'u',
  teamId: 't',
  sessionId: 's',
  origin: 'user',
  locale: 'en',
} as PreviewToolContext

type Definition = { name: string; description?: string; inputSchema?: unknown }

const probe: PreviewToolModule = {
  definitions: [
    {
      name: 'probe',
      description: 'Answers with the word it was given.',
      inputSchema: { type: 'object', properties: { word: { type: 'string' } } },
    },
  ],
  handlers: () => ({ probe: async (args) => toolResult({ echoed: args.word }) }),
}

function modules() {
  return [
    toolModuleFromAiSdkTools(
      createTeamMemoryTools({ userId: 'u', teamId: 't', conversationId: 's' }),
    ),
    toolModuleFromAiSdkTools(createSessionTools('u', 's', 't')),
    toolModuleFromAiSdkTools(createTodoTools('u', 's', 't')),
    threadToolModule(),
    channelToolModule(),
    decisionToolModule(),
    kubeconfigToolModule(),
    probe,
  ]
}

const names = (definitions: readonly unknown[]) =>
  definitions.map((definition) => (definition as Definition).name)
const declared = (runtime?: string) =>
  nuphosToolsSurface(toolModulesForRuntime(modules(), runtime), runtime).toolDefinitions
const enumOf = (definition: unknown) =>
  ((definition as Definition).inputSchema as { properties: { tool: { enum: string[] } } })
    .properties.tool.enum

const byName = (a: string, b: string) => a.localeCompare(b)

describe('lean tools on OpenCode', () => {
  test('declare the eager tools in full and the rest behind the dispatcher', () => {
    const all = names(declared())
    const lean = declared('opencode')
    const eager = all.filter((name) => EAGER_TOOLS.has(name))

    expect(eager.length).toBeGreaterThan(2)
    expect(names(lean)).toEqual([...eager, DISPATCH_TOOL])
    // Every tool is still reachable: declared, or named in the dispatcher's enum.
    expect([...eager, ...enumOf(lean.at(-1))].sort(byName)).toEqual([...all].sort(byName))
    expect(enumOf(lean.at(-1))).not.toContain('request_user_decision')
    // The eager tools keep their own declaration, schema and description alike.
    for (const name of eager)
      expect(lean.find((entry) => (entry as Definition).name === name)).toEqual(
        declared().find((entry) => (entry as Definition).name === name),
      )
    expect(JSON.stringify(lean).length).toBeLessThan(JSON.stringify(declared()).length / 2)
  })

  test('leave every other runtime as it was', () => {
    const all = names(declared())

    for (const runtime of [undefined, 'claude-code', 'codex', 'grok', 'hermes'])
      expect(names(declared(runtime))).toEqual(all)
    expect(names(declared('antigravity'))).toEqual([DISPATCH_TOOL])
  })

  test('run a deferred tool through the dispatcher and an eager one directly', async () => {
    const lean = toolModulesForRuntime(modules(), 'opencode')
    const handlers = mergeToolHandlers(lean, ctx)
    const dispatch = handlers[DISPATCH_TOOL]!

    expect(await dispatch({ tool: 'probe' })).toMatchObject({
      structuredContent: probe.definitions[0] as object,
    })
    expect(await dispatch({ tool: 'probe', arguments: { word: 'pong' } })).toMatchObject({
      structuredContent: { echoed: 'pong' },
    })
    expect(await dispatch({ tool: 'no_such_tool' })).toMatchObject({ isError: true })
    expect(typeof handlers.request_user_decision).toBe('function')
    expect(typeof handlers.todos).toBe('function')
  })
})

const leader = [
  'berga_overview',
  'berga_delegate',
  'berga_propose_bot',
  'berga_stop',
  'berga_tower',
]
const bergaModules = () => [...modules(), ...leaderTools()]
const bergaDeclared = (runtime?: string) =>
  nuphosToolsSurface(toolModulesForRuntime(bergaModules(), runtime, true), runtime).toolDefinitions

describe('lean tools for the Berga with full access (MEP-983)', () => {
  test('on every runtime but Antigravity, only the eager and leader tools are declared in full', () => {
    const all = names(nuphosToolsSurface(toolModulesForRuntime(bergaModules())).toolDefinitions)
    const full = all.filter((name) => EAGER_TOOLS.has(name) || leader.includes(name))

    expect(full).toEqual(expect.arrayContaining(leader))
    for (const runtime of [undefined, 'claude-code', 'codex', 'opencode']) {
      const lean = bergaDeclared(runtime)

      expect(names(lean)).toEqual([...full, DISPATCH_TOOL])
      expect([...full, ...enumOf(lean.at(-1))].sort(byName)).toEqual([...all].sort(byName))
    }
    expect(names(bergaDeclared('antigravity'))).toEqual([DISPATCH_TOOL])
  })

  test('the same definitions every time, and a deferred tool still runs', async () => {
    expect(bergaDeclared('claude-code')).toEqual(bergaDeclared('claude-code'))
    const handlers = mergeToolHandlers(
      toolModulesForRuntime(bergaModules(), 'claude-code', true),
      ctx,
    )

    expect(
      await handlers[DISPATCH_TOOL]!({ tool: 'probe', arguments: { word: 'pong' } }),
    ).toMatchObject({ structuredContent: { echoed: 'pong' } })
    expect(typeof handlers.berga_delegate).toBe('function')
  })
})

const leanHash = (runtime: string | undefined, epoch?: number) =>
  toolsHash(
    nuphosToolsSurface(leanToolModules(modules(), runtime, false, epoch), runtime).toolDefinitions,
  )

describe('the lean tools epoch', () => {
  test('changes the tools hash of a lean runtime', () => {
    expect(leanHash('opencode', LEAN_TOOLS_EPOCH + 1)).not.toBe(leanHash('opencode'))
    expect(leanHash('opencode', LEAN_TOOLS_EPOCH)).toBe(leanHash('opencode'))
    expect(leanHash('opencode')).toBe(toolsHash(declared('opencode')))
  })
  test("leaves every other runtime's hash as it was", () => {
    for (const runtime of [undefined, 'claude-code', 'codex', 'antigravity'])
      expect(leanHash(runtime, LEAN_TOOLS_EPOCH + 1)).toBe(leanHash(runtime))
  })
})
