// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { skybergaEnabled } from '@/mexerica/skyberga/legacy'
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { toolResult } from '@/lib/mcp/protocol'

import { approveAppForComputerUse, approvedFirst } from './local-cua-approval'

import type { AppApprovalDeps } from './local-cua-approval'
import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

const ctx: PreviewToolContext = { userId: 'u1', teamId: 't1', sessionId: 's1', locale: 'en' }
const request = {
  message: 'Allow Computer Use to use "Finder"?',
  meta: { tool_params: { app: 'finder' } },
}

function harness(overrides: Partial<AppApprovalDeps>) {
  const frames: Record<string, unknown>[] = []
  const waits: Record<string, unknown>[] = []
  const deps: AppApprovalDeps = {
    bypass: () => Promise.resolve(false),
    publish: (_ctx, frame) => {
      frames.push(frame)

      return Promise.resolve()
    },
    register: (wait) => {
      waits.push(wait)

      return Promise.resolve({ ...wait, waitId: wait.waitId ?? 'w', createdAt: 0 })
    },
    await: () => Promise.reject(new Error('unexpected wait')),
    timeoutMs: 1_000,
    ownerBotChat: () => Promise.resolve(false),
    ...overrides,
  }

  return { deps, frames, waits }
}

const decided = (decision: string) => () =>
  Promise.resolve({
    status: 'decided' as const,
    decision: { payload: { decision }, resolvedAt: 0 },
  })

describe('approveAppForComputerUse', () => {
  test('parks the turn on its own card and returns the answer', async () => {
    const { deps, frames, waits } = harness({ await: decided('approved') })

    expect(await approveAppForComputerUse(ctx, request, deps)).toBe(true)
    const card = frames[0]?.toolCallId

    expect(waits).toEqual([
      {
        userId: 'u1',
        sessionId: 's1',
        waitId: card,
        kind: 'authorization-rule',
        approvalCard: { toolName: 'local_cua', chatClosable: true },
        toolCall: { title: (frames[0]?.input as { title: string }).title, input: frames[0]?.input },
        timeoutMs: deps.timeoutMs,
      },
    ])

    expect(frames.map((frame) => frame.type)).toEqual([
      'tool-input-available',
      'tool-approval-request',
      'tool-output-available',
    ])

    if (skybergaEnabled()) expect(frames[0]?.input).toEqual({ title: 'Screen control' })
    else expect(frames[0]).toMatchObject({ input: { title: request.message } })
    expect(frames[1]).toMatchObject({ toolCallId: card, approvalId: card })
  })

  test('a rejection or an unanswered card is not an approval', async () => {
    const rejected = harness({ await: decided('rejected') })

    expect(await approveAppForComputerUse(ctx, request, rejected.deps)).toBe(false)
    expect(rejected.frames.at(-1)).toMatchObject({ type: 'tool-output-error' })
    const unanswered = harness({
      await: () =>
        Promise.resolve({ status: 'unanswered' as const, payload: {}, cardText: 'timed out' }),
    })

    expect(await approveAppForComputerUse(ctx, request, unanswered.deps)).toBe(false)
  })

  test('Full Access approves without a wait but leaves the decision in the transcript', async () => {
    const { deps, frames, waits } = harness({ bypass: () => Promise.resolve(true) })

    expect(await approveAppForComputerUse(ctx, request, deps)).toBe(true)
    expect(waits).toEqual([])
    expect(frames[1]).toMatchObject({
      type: 'authorization-decision',
      decision: 'allow',
      layer: 'bypass',
    })
  })
})

test('a shared turn uses the conversation Full Access mode for app approval', async () => {
  const { deps, waits } = harness({
    bypass: async (sessionId, userId) => {
      expect([sessionId, userId]).toEqual(['s1', 'owner'])

      return true
    },
  })

  expect(
    await approveAppForComputerUse({ ...ctx, conversationOwnerUserId: 'owner' }, request, deps),
  ).toBe(true)

  expect(waits).toEqual([])
})

const text = (result: ToolResult) => (result.content[0] as { text: string }).text

describe('approvedFirst', () => {
  const ran: string[] = []
  const module: PreviewToolModule = {
    definitions: [{ name: 'local_exec' }, { name: 'vault_list' }],
    handlers: () => ({
      local_exec: (args) => {
        ran.push(`local_exec ${String(args.command)}`)

        return Promise.resolve(toolResult({ stdout: 'ok' }))
      },
      vault_list: () => {
        ran.push('vault_list')

        return Promise.resolve(toolResult({ items: [] }))
      },
    }),
  }
  const call = async (
    deps: AppApprovalDeps,
    over: Partial<PreviewToolContext> = {},
    name = 'local_exec',
  ) => {
    ran.length = 0
    const handlers = approvedFirst(module, ['local_exec'], deps).handlers({ ...ctx, ...over })

    return handlers[name]!({ command: 'ls' })
  }

  test('asks on a card in Auto mode on a runtime that does not ask, and runs once approved', async () => {
    const { deps, frames, waits } = harness({ await: decided('approved') })
    const result = await call(deps, { agentRuntime: 'opencode' })

    expect(result.isError).toBeUndefined()
    expect(ran).toEqual(['local_exec ls'])
    expect(waits).toHaveLength(1)
    expect(frames.map((frame) => frame.type)).toEqual([
      'tool-input-available',
      'tool-approval-request',
      'tool-output-available',
    ])
    expect(frames[0]?.toolName).toBe('local_exec')
    expect(frames[0]?.input).toEqual(
      skybergaEnabled() ? { title: 'This action' } : { command: 'ls' },
    )
  })

  test('does not run what the person does not approve', async () => {
    const { deps } = harness({ await: decided('rejected') })
    const result = await call(deps, { agentRuntime: 'opencode' })

    expect(result.isError).toBe(true)
    expect(text(result)).toBe('Not run: This action was not approved.')
    expect(ran).toEqual([])
  })

  test('runs at once with Full Access, without a card', async () => {
    const { deps, frames, waits } = harness({ bypass: () => Promise.resolve(true) })
    const result = await call(deps, { agentRuntime: 'opencode', turnOrigin: 'trigger' })

    expect(result.isError).toBeUndefined()
    expect(ran).toEqual(['local_exec ls'])
    expect([frames, waits]).toEqual([[], []])
  })

  test('refuses an automatic turn, which nobody is there to approve', async () => {
    const { deps, frames, waits } = harness({})
    const result = await call(deps, { agentRuntime: 'opencode', turnOrigin: 'trigger' })

    expect(result.isError).toBe(true)
    expect(text(result)).toStartWith('Not run: This action needs approval')
    expect(ran).toEqual([])
    expect([frames, waits]).toEqual([[], []])
  })

  test("still asks an automatic turn in the owner's own Bot chat", async () => {
    const { deps, waits } = harness({
      await: decided('approved'),
      ownerBotChat: () => Promise.resolve(true),
    })
    const result = await call(deps, { agentRuntime: 'opencode', turnOrigin: 'trigger' })

    expect(result.isError).toBeUndefined()
    expect(ran).toEqual(['local_exec ls'])
    expect(waits).toHaveLength(1)
  })

  test('leaves the tools it was not given alone', async () => {
    const { deps, frames } = harness({})
    const result = await call(
      deps,
      { agentRuntime: 'opencode', turnOrigin: 'trigger' },
      'vault_list',
    )

    expect(result.isError).toBeUndefined()
    expect(ran).toEqual(['vault_list'])
    expect(frames).toEqual([])
  })

  test.each([['claude-code'], ['antigravity'], [undefined]])(
    'adds nothing on %p, whose own request already reaches the permission bridge',
    async (agentRuntime) => {
      const { deps, frames, waits } = harness({
        bypass: () => Promise.reject(new Error('unexpected Full Access lookup')),
      })
      const result = await call(deps, { agentRuntime, turnOrigin: 'trigger' })

      expect(result.isError).toBeUndefined()
      expect(ran).toEqual(['local_exec ls'])
      expect([frames, waits]).toEqual([[], []])
    },
  )

  describe('on Codex', () => {
    const codex = { agentRuntime: 'codex' }

    test('starts in a mode that sends no permission request, so the server decides', () => {
      const config = readFileSync(
        join(import.meta.dir, '../../../../../runtime/image/openab-config.codex.toml'),
        'utf8',
      )

      expect(config).toMatch(/^INITIAL_AGENT_MODE = "agent-full-access"$/mu)
    })

    test('asks on a card without Full Access, and runs once approved', async () => {
      const { deps, frames, waits } = harness({ await: decided('approved') })
      const result = await call(deps, codex)

      expect(result.isError).toBeUndefined()
      expect(ran).toEqual(['local_exec ls'])
      expect(waits).toHaveLength(1)
      expect(frames.map((frame) => frame.type)).toContain('tool-approval-request')
    })

    test('runs at once with Full Access, without a card', async () => {
      const { deps, frames, waits } = harness({ bypass: () => Promise.resolve(true) })
      const result = await call(deps, codex)

      expect(result.isError).toBeUndefined()
      expect(ran).toEqual(['local_exec ls'])
      expect([frames, waits]).toEqual([[], []])
    })

    test('refuses an automatic turn, which nobody is there to approve', async () => {
      const { deps, frames, waits } = harness({})
      const result = await call(deps, { ...codex, turnOrigin: 'trigger' })

      expect(result.isError).toBe(true)
      expect(text(result)).toStartWith('Not run: This action needs approval')
      expect(ran).toEqual([])
      expect([frames, waits]).toEqual([[], []])
    })

    test('still asks for meeting_join with Full Access', async () => {
      const joined: string[] = []
      const meetings: PreviewToolModule = {
        definitions: [{ name: 'meeting_join' }],
        handlers: () => ({
          meeting_join: () => {
            joined.push('meeting_join')

            return Promise.resolve(toolResult({ ok: true }))
          },
        }),
      }
      const { deps, waits } = harness({
        bypass: () => Promise.resolve(true),
        await: decided('approved'),
      })
      const result = await approvedFirst(meetings, ['meeting_join'], deps).handlers({
        ...ctx,
        ...codex,
      }).meeting_join!({ url: 'https://meet.example/abc' })

      expect(result.isError).toBeUndefined()
      expect(joined).toEqual(['meeting_join'])
      expect(waits).toHaveLength(1)
    })
  })
})

test('native approval registers the safe details and publishes only redacted input', async () => {
  const module: PreviewToolModule = {
    definitions: [{ name: 'local_cua' }],
    handlers: () => ({ local_cua: async () => toolResult({ ok: true }) }),
  }

  for (const [input, summary] of [
    [
      { tool: 'mac_type_text', arguments: { pid: 42, text: 'PRIVATE_INPUT' } },
      { tool: 'mac_type_text', pid: 42, characters: 13 },
    ],
    [
      {
        tool: 'chrome_open',
        arguments: {
          url: 'https://PRIVATE_USER:PRIVATE_PW@example.test/PRIVATE_PATH?key=PRIVATE_QUERY',
        },
      },
      { tool: 'chrome_open', origin: 'https://example.test' },
    ],
    [
      { tool: 'mac_press_key', arguments: { pid: 42, key: 'ENTER', modifiers: ['command'] } },
      { tool: 'mac_press_key', pid: 42, key: 'enter', modifiers: ['command'] },
    ],
    [
      {
        tool: 'chrome_press_key',
        arguments: {
          element: { tab: 'tab', frame: 'frame', document: 'doc', revision: 1, ref: 'ref' },
          key: 'Escape',
        },
      },
      { tool: 'chrome_press_key', key: 'escape', modifiers: [] },
    ],
  ] as const) {
    const { deps, frames, waits } = harness({ await: decided('approved') })
    const { local_cua: handler } = approvedFirst(module, ['local_cua'], deps).handlers({
      ...ctx,
      agentRuntime: 'opencode',
    })

    expect((await handler!(input)).isError).toBeUndefined()
    expect(waits[0]).toMatchObject({ nativeCuaSummary: summary })
    expect(JSON.stringify(waits)).not.toContain('PRIVATE_')
    expect(frames[0]).toMatchObject({ input: { tool: input.tool, arguments: '[REDACTED]' } })
    expect(frames[1]).toMatchObject({ type: 'tool-approval-request', hasNativeCuaSummary: true })
    expect(frames[1]).not.toHaveProperty('nativeCuaSummary')
    expect(JSON.stringify(frames)).not.toMatch(
      /PRIVATE_|example\.test|"(?:characters|pid|key|modifiers)"/,
    )
  }
})
