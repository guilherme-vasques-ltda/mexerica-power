import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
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
import { handleMcpHttpPayload, toolResult } from '@/lib/mcp/protocol'

import { BERGA_ALWAYS_LOADED } from './berga/always-loaded'
import { leaderTools } from './berga/tools'
import { EAGER_TOOLS, LEAN_TOOLS_EPOCH, isLeanRuntime, leanToolModules } from './lean-tools'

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

    for (const runtime of [undefined, 'claude-code', 'grok', 'hermes'])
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
    expect(await dispatch({ tool: 'probe', arguments: { text: 'pong' } })).toMatchObject({
      isError: true,
    })
    expect(await dispatch({ tool: 'no_such_tool' })).toMatchObject({ isError: true })
    expect(typeof handlers.request_user_decision).toBe('function')
    expect(typeof handlers.todos).toBe('function')
  })
})

const leader = [
  'berga_bots',
  'berga_overview',
  'berga_delegate',
  'berga_method',
  'berga_director_lessons',
  'berga_director_settings',
  'berga_disk_space',
  'berga_propose_bot',
  'berga_propose_loop_action',
  'berga_stop',
  'berga_tower',
  'mexerica_docs',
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

const upFront = (definitions: readonly unknown[]) =>
  names(
    definitions.filter(
      (definition) =>
        (definition as { _meta?: Record<string, unknown> })._meta?.['anthropic/alwaysLoad'],
    ),
  ).sort(byName)

describe('Berga with full access loads its coordination tools up front (MEP-1020)', () => {
  const previous = config.mexericaBergaAlwaysLoaded

  afterEach(() => {
    config.mexericaBergaAlwaysLoaded = previous
  })

  test('every name marked is one of its real coordination tools', () => {
    const real = new Set(names(leaderTools().flatMap((module) => module.definitions)))

    expect([...BERGA_ALWAYS_LOADED].filter((name) => !real.has(name))).toEqual([])
  })

  test('on by default: the coordination tools and the dispatcher, with the same tools to call', () => {
    expect(previous).toBe(true)
    const on = bergaDeclared('claude-code')

    expect(upFront(on)).toEqual(
      [...BERGA_ALWAYS_LOADED, DISPATCH_TOOL, 'request_user_decision', 'todos'].sort(byName),
    )
    config.mexericaBergaAlwaysLoaded = false
    const off = bergaDeclared('claude-code')

    expect(upFront(off)).toEqual(['request_user_decision', 'todos'])
    expect(names(off)).toEqual(names(on))
    expect(enumOf(off.at(-1))).toEqual(enumOf(on.at(-1)))
  })

  test('a Bot is never marked by it', () => {
    expect(upFront(declared('claude-code'))).toEqual(['request_user_decision', 'todos'])
    expect(upFront(declared('codex'))).toEqual(['request_user_decision', 'todos'])
  })
})

const leanHash = (runtime: string | undefined, epoch?: number) =>
  toolsHash(
    nuphosToolsSurface(leanToolModules(modules(), runtime, false, epoch), runtime).toolDefinitions,
  )

test('Pi declares what OpenCode declares', () => {
  expect(declared('pi')).toEqual(declared('opencode'))
  expect(leanHash('pi')).not.toBe(toolsHash(declared()))
})

describe('lean tools on Codex', () => {
  const codex = config.mexericaLeanToolsCodex

  afterEach(() => {
    config.mexericaLeanToolsCodex = codex
  })

  test('are on by default and declare what OpenCode declares', () => {
    expect(codex).toBe(true)
    expect(isLeanRuntime('codex')).toBe(true)
    expect(declared('codex')).toEqual(declared('opencode'))
    expect(leanHash('codex')).toBe(leanHash('opencode'))
    expect(leanHash('codex')).not.toBe(toolsHash(declared()))
  })

  test('switched off, declare every tool exactly as before', () => {
    config.mexericaLeanToolsCodex = false
    const full = nuphosToolsSurface(modules(), 'codex')

    expect(isLeanRuntime('codex')).toBe(false)
    expect(
      JSON.stringify(nuphosToolsSurface(toolModulesForRuntime(modules(), 'codex'), 'codex')),
    ).toBe(JSON.stringify(full))
    expect(leanHash('codex', LEAN_TOOLS_EPOCH)).toBe(toolsHash(full.toolDefinitions))
    expect(leanHash('codex', LEAN_TOOLS_EPOCH + 1)).toBe(leanHash('codex', LEAN_TOOLS_EPOCH))
  })

  test("never change OpenCode's surface or hash", () => {
    const on = JSON.stringify(declared('opencode'))
    const hash = leanHash('opencode')

    config.mexericaLeanToolsCodex = false
    expect(JSON.stringify(declared('opencode'))).toBe(on)
    expect(leanHash('opencode')).toBe(hash)
  })

  test('log each dispatched call by tool name and step alone', async () => {
    const lines: string[] = []
    const log = spyOn(console, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line))
    })

    try {
      const dispatch = mergeToolHandlers(toolModulesForRuntime(modules(), 'codex'), ctx)[
        DISPATCH_TOOL
      ]!

      await dispatch({ query: 'secret query' })
      await dispatch({ tool: 'probe' })
      await dispatch({ tool: 'probe', arguments: { word: 'private-word' } })
      await dispatch({ tool: 'private-name', arguments: {} })
    } finally {
      log.mockRestore()
    }
    const events = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((event) => event.event === 'mexerica.lean_tools.dispatched')
      .map(({ ts: _ts, level: _level, event: _event, ...rest }) => rest)

    expect(events).toEqual([
      { runtime: 'codex', step: 'search', tool: 'unlisted' },
      { runtime: 'codex', step: 'describe', tool: 'probe' },
      { runtime: 'codex', step: 'run', tool: 'probe' },
      { runtime: 'codex', step: 'run', tool: 'unlisted' },
    ])
    expect(lines.join('\n')).not.toMatch(/secret query|private-word|private-name/)
  })
})

test('a Wiki tool whose access ended says so, called directly or through the dispatcher', async () => {
  const dispatch = mergeToolHandlers(toolModulesForRuntime(modules(), 'opencode'), ctx)[
    DISPATCH_TOOL
  ]!
  const direct = await handleMcpHttpPayload(
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'wiki_read', arguments: {} } },
    {},
    nuphosToolsSurface(modules(), 'claude-code'),
  )

  for (const answer of [await dispatch({ tool: 'wiki_read', arguments: { id: 'a' } }), direct])
    expect(JSON.stringify(answer)).toContain('Do not guess or use earlier results')
})

test('a search for Wiki tools says when the conversation has none, and lists them when it does', async () => {
  const search = (extra: PreviewToolModule[]) =>
    mergeToolHandlers(toolModulesForRuntime([...modules(), ...extra], 'opencode'), ctx)[
      DISPATCH_TOOL
    ]!({ query: 'wiki' })
  const wiki: PreviewToolModule = {
    definitions: [{ name: 'wiki_search', description: 'Search the Wiki.', inputSchema: {} }],
    handlers: () => ({}),
  }

  expect(JSON.stringify(await search([]))).toContain('say which one is missing and finish')
  expect(JSON.stringify(await search([wiki]))).toContain('Search the Wiki.')
})

describe('the lean tools epoch', () => {
  test('changes the tools hash of a lean runtime', () => {
    expect(leanHash('opencode', LEAN_TOOLS_EPOCH + 1)).not.toBe(leanHash('opencode'))
    expect(leanHash('opencode', LEAN_TOOLS_EPOCH)).toBe(leanHash('opencode'))
    expect(leanHash('opencode')).toBe(toolsHash(declared('opencode')))
  })
  test("leaves every other runtime's hash as it was", () => {
    for (const runtime of [undefined, 'claude-code', 'antigravity'])
      expect(leanHash(runtime, LEAN_TOOLS_EPOCH + 1)).toBe(leanHash(runtime))
    expect(leanHash('codex', LEAN_TOOLS_EPOCH + 1)).not.toBe(leanHash('codex'))
  })
})
