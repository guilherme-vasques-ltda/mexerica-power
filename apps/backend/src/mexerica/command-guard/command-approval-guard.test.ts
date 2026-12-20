import { expect, test } from 'bun:test'

import {
  NOT_APPROVED,
  commandApproval,
  gateComputerTools,
} from '../computer-access/command-approval'

import { gateBoxDelete } from './box-gate'

import type { CommandApprovalDeps } from '../computer-access/command-approval'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

const turn = { userId: 'owner', teamId: 't1', sessionId: 's1', origin: 'user' as const }
const mac = { deviceId: 'mac', label: 'Mac mini', ownerUserId: 'owner' }

function fullAccess(answer: 'approved' | 'rejected', asked: string[]): CommandApprovalDeps {
  return {
    bypass: async () => true,
    ask: async (_ctx, input) => {
      asked.push(input.line)

      return answer
    },
    ownerBotChat: async () => null,
  }
}

function gated(answer: 'approved' | 'rejected', asked: string[], ran: string[]) {
  const tool = (name: string) => ({
    execute: async (input: Record<string, unknown>) => {
      ran.push(`${name}:${String(input.command ?? input.data)}`)

      return 'ran'
    },
  })

  return gateComputerTools(
    { local_exec: tool('local_exec'), local_terminal: tool('local_terminal') },
    () => [mac],
    commandApproval(turn, 'codex', fullAccess(answer, asked)),
  ) as Record<string, { execute: (input: unknown, options: unknown) => Promise<unknown> }>
}

test('Full Access still asks before a destructive command, and a no runs nothing', async () => {
  const asked: string[] = []
  const ran: string[] = []
  const tools = gated('rejected', asked, ran)

  expect(await tools.local_exec!.execute({ command: 'rm -rf ~' }, {})).toEqual({
    error: NOT_APPROVED,
  })
  expect(asked).toEqual(['Allow on Mac mini: rm -rf ~'])
  expect(ran).toEqual([])
})

test('Full Access runs an ordinary command without a card', async () => {
  const asked: string[] = []
  const ran: string[] = []
  const tools = gated('rejected', asked, ran)

  expect(await tools.local_exec!.execute({ command: 'rm -rf ./build' }, {})).toBe('ran')
  expect(asked).toEqual([])
  expect(ran).toEqual(['local_exec:rm -rf ./build'])
})

test('a destructive command approved on the card runs', async () => {
  const asked: string[] = []
  const ran: string[] = []

  expect(
    await gated('approved', asked, ran).local_exec!.execute({ command: 'git push -f' }, {}),
  ).toBe('ran')
  expect(asked).toHaveLength(1)
})

test('a terminal line split over writes is asked for when it ends', async () => {
  const asked: string[] = []
  const ran: string[] = []
  const tools = gated('rejected', asked, ran)
  const write = (data: string) =>
    tools.local_terminal!.execute({ action: 'write', terminalId: 'guard-term', data }, {})

  expect(await write('rm -rf \\')).toBe('ran')
  expect(await write('~')).toEqual({ error: NOT_APPROVED })
  expect(asked).toEqual(['Allow on Mac mini: rm -rf \\\n~'])
})

test('a destructive command in an automatic turn with nobody to ask is refused', async () => {
  const asked: string[] = []
  const approve = commandApproval(
    { ...turn, origin: 'trigger' as const },
    'codex',
    fullAccess('approved', asked),
  )

  expect(await approve?.(mac, 'rm -rf /', undefined, false, true)).toBeString()
  expect(asked).toEqual([])
})

function boxModule(ran: string[]): PreviewToolModule {
  return {
    definitions: [],
    handlers: () => ({
      update_box: async (args) => {
        ran.push(String(args.action))

        return { content: [{ type: 'text', text: 'done' }] }
      },
    }),
  }
}

const ctx = { ...turn, agentRuntime: 'codex' } as unknown as PreviewToolContext

test('deleting a Box with Full Access asks first', async () => {
  const asked: string[] = []
  const ran: string[] = []
  const approve = commandApproval(turn, 'codex', fullAccess('rejected', asked))
  const handlers = gateBoxDelete(boxModule(ran), ctx, approve).handlers(ctx)

  expect(await handlers.update_box!({ deviceId: 'box-1', action: 'delete' })).toMatchObject({
    isError: true,
  })
  expect(asked).toHaveLength(1)
  expect(ran).toEqual([])
  await handlers.update_box!({ deviceId: 'box-1', action: 'stop' })
  expect(asked).toHaveLength(1)
  expect(ran).toEqual(['stop'])
})

test('an agent that asks for every call keeps its own card for a Box', () => {
  const module = boxModule([])

  const claude = { ...ctx, agentRuntime: 'claude-code' } as PreviewToolContext

  expect(gateBoxDelete(module, claude)).toBe(module)
})
