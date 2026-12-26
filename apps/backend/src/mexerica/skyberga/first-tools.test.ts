// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, spyOn, test } from 'bun:test'
import { config } from '@/config'
import * as db from '@/lib/agent/db'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { toolModulesForRuntime } from '@/lib/claude-code-preview/preview-tools/index'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { toolResult } from '@/lib/mcp/protocol'
import { stepsToolDefinition } from './steps-tool'
import { skybergaTurnLine } from './session-permission'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const deviceTools = [
  'skyberga_show',
  'skyberga_act',
  'skyberga_steps',
  'skyberga_ink',
  'chrome_extension',
]
const other = ['render_chart', 'todos', 'request_user_decision', 'vault_get']
const groups: PreviewToolModule[] = [...deviceTools, ...other].map((name) => ({
  definitions: [
    name === 'skyberga_steps' ? stepsToolDefinition : { name, inputSchema: { type: 'object' } },
  ],
  handlers: () => ({ [name]: async (args) => toolResult({ name, args }) }),
}))
const names = (modules: PreviewToolModule[]) =>
  modules.flatMap((m) => m.definitions.map((d) => (d as { name: string }).name))

test('only the server marker on the matching personal chat selects the screen catalog', async () => {
  const own = { sessionId: 'chat', userId: 'owner', teamId: 'team' }
  const read = spyOn(db, 'getConversationBySessionId').mockResolvedValue({
    ...own,
    skybergaChat: { deviceId: 'computer' },
  } as never)

  try {
    expect((await resolvePreviewToolContext(own)).skybergaChat).toBe(true)
    for (const diff of [
      { userId: 'other' },
      { teamId: 'other' },
      { sessionId: 'other' },
      { conversationOwnerUserId: 'other' },
    ])
      expect((await resolvePreviewToolContext({ ...own, ...diff })).skybergaChat).toBeUndefined()
    read.mockResolvedValue({ ...own, claudeCodePreviewContext: { skybergaChat: true } } as never)
    expect((await resolvePreviewToolContext(own)).skybergaChat).toBeUndefined()
  } finally {
    read.mockRestore()
  }
})

test('the first call can open a requested target or read the screen without guessing a browser', async () => {
  const line = await skybergaTurnLine(
    { userId: 'owner', teamId: 'team', sessionId: 'chat', humanTurn: true },
    {
      enabled: () => true,
      status: async () => ({ grant: { mode: 'act' }, steps: true, pointer: false }),
    },
  )

  expect(line).toContain('{"steps":[{"action":"open_app","app":')
  expect(line).toContain('{"steps":[{"action":"open_url","url":')
  expect(line).toContain('{"steps":[]}')
  expect(line).not.toContain('Chrome')
})

test.each(['claude-code', 'codex', 'opencode'])(
  'only screen tools need full declarations in a Skyberga chat on %s',
  async (runtime) => {
    const result = toolModulesForRuntime(groups, runtime, false, true)
    const handlers = mergeToolHandlers(result, {} as PreviewToolContext)
    const dispatch = handlers[DISPATCH_TOOL]!

    expect(names(result)).toEqual([...deviceTools, DISPATCH_TOOL])
    expect(result.flatMap((m) => m.definitions)).toContainEqual(stepsToolDefinition)
    expect(await handlers.skyberga_steps!({ steps: [] })).toMatchObject({
      structuredContent: { name: 'skyberga_steps' },
    })
    for (const tool of other) {
      expect(await dispatch({ tool })).toMatchObject({ structuredContent: { name: tool } })
      expect(await dispatch({ tool, arguments: { value: 1 } })).toMatchObject({
        structuredContent: { name: tool, args: { value: 1 } },
      })
    }
    expect(await dispatch({ tool: 'skyberga_steps', arguments: {} })).toMatchObject({
      isError: true,
    })
    expect(await dispatch({ tool: 'unknown', arguments: {} })).toMatchObject({ isError: true })
  },
)

test('regular chats, coordinators, the single-tool runtime and sessions without steps are unchanged', () => {
  expect(names(toolModulesForRuntime(groups, 'claude-code'))).toEqual(names(groups))
  expect(names(toolModulesForRuntime(groups, 'antigravity', false, true))).toEqual([DISPATCH_TOOL])
  expect(names(toolModulesForRuntime(groups, 'codex', true, true))).toEqual(
    names(toolModulesForRuntime(groups, 'codex', true)),
  )
  const basic = groups.slice(deviceTools.length)

  expect(names(toolModulesForRuntime(basic, 'claude-code', false, true))).toEqual(names(basic))
})

test('disabling the compact catalog on Codex also restores the full Skyberga catalog', () => {
  const enabled = config.mexericaLeanToolsCodex

  try {
    config.mexericaLeanToolsCodex = false
    expect(toolModulesForRuntime(groups, 'codex', false, true)).toBe(groups)
  } finally {
    config.mexericaLeanToolsCodex = enabled
  }
})
