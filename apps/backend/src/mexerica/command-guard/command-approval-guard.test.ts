import { expect, test } from 'bun:test'

import {
  NOT_APPROVED,
  SHOWN_COMMAND_CHARS,
  TOO_LONG,
  commandApproval,
  gateComputerTools,
} from '../computer-access/command-approval'

import { gateBoxDelete } from './box-gate'
import { guardToolCall } from './guard'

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

function gated(
  answer: 'approved' | 'rejected',
  asked: string[],
  ran: string[],
  fails = new Set<string>(),
) {
  const tool = (name: string) => ({
    execute: async (input: Record<string, unknown>) => {
      const what = String(input.command ?? input.data)

      if (fails.has(what)) return { error: 'the terminal is gone' }
      ran.push(`${name}:${what}`)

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

test('a refused continuation keeps the line, so asking again shows all of it', async () => {
  const asked: string[] = []
  const tools = gated('rejected', asked, [])
  const write = (data: string) =>
    tools.local_terminal!.execute({ action: 'write', terminalId: 'kept-term', data }, {})

  await write('rm -rf \\')
  await write('~')
  expect(await write('~')).toEqual({ error: NOT_APPROVED })
  expect(asked).toEqual(['Allow on Mac mini: rm -rf \\\n~', 'Allow on Mac mini: rm -rf \\\n~'])
})

test('a terminal write that failed does not move the working folder', async () => {
  const asked: string[] = []
  const tools = gated('rejected', asked, [], new Set(['cd /']))
  const write = (terminalId: string, data: string) =>
    tools.local_terminal!.execute({ action: 'write', terminalId, data }, {})

  expect(await write('cd-failed', 'cd /')).toEqual({ error: 'the terminal is gone' })
  expect(await write('cd-failed', 'rm -rf etc')).toBe('ran')
  expect(asked).toEqual([])
  const ok = gated('rejected', asked, [])

  await ok.local_terminal!.execute({ action: 'write', terminalId: 'cd-ok', data: 'cd /' }, {})
  expect(
    await ok.local_terminal!.execute(
      { action: 'write', terminalId: 'cd-ok', data: 'rm -rf etc' },
      {},
    ),
  ).toEqual({ error: NOT_APPROVED })
})

test('an agent that asks for every call still has its terminal followed', async () => {
  const tools = gateComputerTools(
    { local_terminal: { execute: async () => 'ran' } },
    () => [mac],
    undefined,
  ) as Record<string, { execute: (input: unknown, options: unknown) => Promise<unknown> }>

  await tools.local_terminal!.execute(
    { action: 'write', terminalId: 'bridge-term', data: 'cd /' },
    {},
  )
  expect(
    guardToolCall('local_terminal', {
      action: 'write',
      terminalId: 'bridge-term',
      data: 'rm -rf etc',
    }).catastrophic,
  ).toBe(true)
})

test('a destructive command too long to show is refused, without pointing to a script', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'codex', fullAccess('approved', asked))
  const long = `rm -rf / ${'x'.repeat(SHOWN_COMMAND_CHARS)}`
  const refusal = await approve?.(mac, long, undefined, false, true)

  expect(refusal).toBe(TOO_LONG(long.length))
  expect(refusal).not.toMatch(/script|file/iu)
  expect(refusal).toMatch(/split/iu)
  expect(asked).toEqual([])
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
  const handlers = gateBoxDelete(boxModule(ran), ctx, approve, async () => null).handlers(ctx)

  expect(await handlers.update_box!({ deviceId: 'box-1', action: 'delete' })).toMatchObject({
    isError: true,
  })
  expect(asked).toHaveLength(1)
  expect(ran).toEqual([])
  await handlers.update_box!({ deviceId: 'box-1', action: 'stop' })
  expect(asked).toHaveLength(1)
  expect(ran).toEqual(['stop'])
})

test('the Box card speaks the language the account picked', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'codex', fullAccess('rejected', asked))
  const handlers = gateBoxDelete(boxModule([]), ctx, approve, async () => 'pt-BR').handlers(ctx)

  await handlers.update_box!({ deviceId: 'box-1', action: 'delete' })
  expect(asked).toEqual(['Allow on Box: Apagar a Box box-1 e o disco dela'])
})

test('an agent that asks for every call keeps its own card for a Box', () => {
  const module = boxModule([])

  const claude = { ...ctx, agentRuntime: 'claude-code' } as PreviewToolContext

  expect(gateBoxDelete(module, claude)).toBe(module)
})
