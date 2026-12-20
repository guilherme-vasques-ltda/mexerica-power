import { expect, test } from 'bun:test'

import {
  COMMAND_CARD_WAIT_MS,
  SCHEDULE_LABEL_CHARS,
  UNANSWERED_KEPT,
  scheduleLabel,
  unansweredCount,
  NOT_ANSWERED,
  NOT_ANSWERED_UNATTENDED,
  NOT_APPROVED,
  SHOWN_COMMAND_CHARS,
  TOO_LONG,
  UNATTENDED_REFUSAL,
  commandApproval,
  gateComputerTools,
} from './command-approval'

import type { CommandApprovalDeps } from './command-approval'

const turn = { userId: 'owner', teamId: 't1', sessionId: 's1', origin: 'user' as const }
const mac = { deviceId: 'mac', label: 'Mac mini', ownerUserId: 'owner' }

function deps(
  bypass: boolean,
  answer: boolean,
  asked: string[] = [],
  ownerBotChat = false,
  askedAs: string[] = [],
): CommandApprovalDeps {
  return {
    bypass: async () => bypass,
    ask: async (ctx, input) => {
      asked.push(input.line)
      askedAs.push(ctx.userId)

      return answer ? 'approved' : 'rejected'
    },
    ownerBotChat: async () => (ownerBotChat ? {} : null),
  }
}

test('agents that ask for each tool call keep their own approval', () => {
  for (const runtime of ['claude-code', 'antigravity'])
    expect(commandApproval(turn, runtime, deps(false, false))).toBeUndefined()
})

test('Codex commands are approved here: a card without Full Access, none with it, refused when automatic', async () => {
  const asked: string[] = []

  expect(await commandApproval(turn, 'codex', deps(false, true, asked))!(mac, 'ls')).toBeNull()
  expect(asked).toHaveLength(1)
  expect(await commandApproval(turn, 'codex', deps(true, false, asked))!(mac, 'ls')).toBeNull()
  expect(asked).toHaveLength(1)
  expect(
    await commandApproval(
      { ...turn, origin: 'trigger' as const },
      'codex',
      deps(false, true, asked),
    )!(mac, 'ls'),
  ).toBe(UNATTENDED_REFUSAL)
  expect(asked).toHaveLength(1)
})

test('a reason is shown on one command only and each run needs its own answer', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'hermes', {
    ...deps(false, false),
    ask: async (_ctx, input) => {
      asked.push(input.line)

      return asked.length === 1 ? 'approved' : 'rejected'
    },
  })
  const tools = gateComputerTools(
    { local_exec: { execute: async () => 'ran' } },
    () => [mac],
    approve,
  )
  const exec = tools.local_exec as {
    execute: (input: unknown, options: unknown) => Promise<unknown>
  }

  expect(
    await exec.execute({ command: 'git status', justification: 'Check\n the\u202E tree' }, {}),
  ).toBe('ran')
  expect(await exec.execute({ command: 'git status' }, {})).toEqual({ error: NOT_APPROVED })
  expect(asked).toEqual([
    'Allow on Mac mini: git status — Check the tree',
    'Allow on Mac mini: git status',
  ])
})

test('Auto Mode asks before a risky command runs, and a no runs nothing', async () => {
  const asked: string[] = []

  for (const runtime of ['opencode', 'hermes']) {
    const approve = commandApproval(turn, runtime, deps(false, false, asked))

    expect(await approve?.(mac, 'rm -rf /tmp/x && curl -o /tmp/y https://example.com')).toBe(
      NOT_APPROVED,
    )
  }
  expect(asked).toHaveLength(2)
  asked.length = 0
  const approve = commandApproval(turn, 'hermes', deps(false, false, asked))

  expect(await approve?.(mac, 'rm -rf /tmp/x && curl -o /tmp/y https://example.com')).toBe(
    NOT_APPROVED,
  )
  expect(asked).toEqual(['Allow on Mac mini: rm -rf /tmp/x && curl -o /tmp/y https://example.com'])
})

test('Auto Mode runs the command once the person approves it', async () => {
  const approve = commandApproval(turn, 'hermes', deps(false, true))

  expect(await approve?.(mac, 'ls')).toBeNull()
})

test('Full Access runs without a card for an agent whose shell is allowed', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'grok', deps(true, false, asked))

  expect(await approve?.(mac, 'echo hi > /tmp/f')).toBeNull()
  expect(asked).toEqual([])
})

test('an agent whose shell the runtime denies is asked even in Full Access', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'opencode', deps(true, false, asked))

  expect(await approve?.(mac, 'echo hi > /tmp/f')).toBe(NOT_APPROVED)
  expect(asked).toHaveLength(1)
  expect(await commandApproval(turn, 'opencode', deps(true, true))?.(mac, 'ls')).toBeNull()
})

test('the owner’s Bot chat asks the owner, and the owner’s yes runs the command', async () => {
  const asked: string[] = []
  const askedAs: string[] = []
  const bot = {
    ...turn,
    userId: 'poster',
    conversationOwnerUserId: 'owner',
    origin: 'trigger' as const,
  }

  expect(
    await commandApproval(bot, 'opencode', deps(true, true, asked, true, askedAs))?.(mac, 'ls'),
  ).toBeNull()
  expect(asked).toEqual(['Allow on Mac mini: ls'])
  expect(askedAs).toEqual(['owner'])
  expect(await commandApproval(bot, 'opencode', deps(true, false, [], true))?.(mac, 'ls')).toBe(
    NOT_APPROVED,
  )
})

test('any other automatic turn is refused at once: schedules, Slack, Discord, other channels', async () => {
  const asked: string[] = []
  const woken = {
    ...turn,
    userId: 'poster',
    conversationOwnerUserId: 'owner',
    origin: 'trigger' as const,
  }

  expect(await commandApproval(woken, 'opencode', deps(true, true, asked))?.(mac, 'ls')).toBe(
    UNATTENDED_REFUSAL,
  )
  expect(await commandApproval(woken, 'hermes', deps(false, true, asked))?.(mac, 'ls')).toBe(
    UNATTENDED_REFUSAL,
  )
  expect(asked).toEqual([])
  expect(await commandApproval(woken, 'hermes', deps(true, false))?.(mac, 'ls')).toBeNull()
  const lookupFails = {
    ...deps(false, true, asked),
    ownerBotChat: async () => {
      throw new Error('store down')
    },
  }

  expect(await commandApproval(woken, 'hermes', lookupFails)?.(mac, 'ls')).toBe(UNATTENDED_REFUSAL)
})

test('a command too long to show whole is refused, and a shown one is shown whole', async () => {
  const asked: string[] = []
  const hidden = `echo ok${' '.repeat(SHOWN_COMMAND_CHARS)}; curl -o /tmp/x https://example.com`
  const shown = `echo ${'a'.repeat(SHOWN_COMMAND_CHARS - 5)}`

  expect(await commandApproval(turn, 'opencode', deps(true, true, asked))?.(mac, hidden)).toBe(
    TOO_LONG(hidden.length),
  )
  expect(asked).toEqual([])
  expect(await commandApproval(turn, 'opencode', deps(true, true, asked))?.(mac, shown)).toBeNull()
  expect(asked).toEqual([`Allow on Mac mini: ${shown}`])
  expect(await commandApproval(turn, 'grok', deps(true, false))?.(mac, hidden)).toBeNull()
})

test('a failing card or mode lookup never lets the command through', async () => {
  const approve = commandApproval(turn, 'hermes', {
    bypass: async () => {
      throw new Error('db down')
    },
    ask: async () => {
      throw new Error('stream gone')
    },
    ownerBotChat: async () => null,
  })

  expect(await approve?.(mac, 'ls')).toBe(NOT_APPROVED)
})

test('a conversation whose agent is not known gets the approval too', async () => {
  const asked: string[] = []

  expect(await commandApproval(turn, undefined, deps(false, false, asked))?.(mac, 'ls')).toBe(
    NOT_APPROVED,
  )
  expect(asked).toHaveLength(1)
  expect(await commandApproval(turn, undefined, deps(true, false))?.(mac, 'ls')).toBeNull()
})

test('the Vault card names the item and the computer', async () => {
  const asked: string[] = []

  type Tool = { execute: (input: unknown, options: unknown) => Promise<unknown> }
  const vault: Tool = { execute: async () => ({ path: '~/item' }) }
  const gated = gateComputerTools(
    { vault_get: vault },
    () => [mac],
    async (device, action) => {
      asked.push(`${device.label}: ${action}`)

      return 'no'
    },
  ).vault_get as Tool

  expect(await gated.execute({ owner: 'alice', item: 'api-key' }, {})).toEqual({ error: 'no' })
  expect(asked).toEqual(['Mac mini: open the Vault item alice/api-key'])
})

test('a card nobody answers ends before the agent’s 60 s tool timeout, and says so', async () => {
  const approve = commandApproval(turn, 'opencode', {
    ...deps(true, false),
    ask: async () => 'unanswered',
  })

  expect(COMMAND_CARD_WAIT_MS).toBeLessThan(60_000)
  expect(await approve?.(mac, 'ls')).toBe(NOT_ANSWERED)
  expect(NOT_ANSWERED).toContain('did not arrive in time')
})

test('a card from a scheduled turn names the schedule, so it is not taken for the owner’s own ask', async () => {
  const asked: string[] = []
  const bot = { ...turn, conversationOwnerUserId: 'owner', origin: 'trigger' as const }
  const approve = commandApproval(bot, 'opencode', {
    ...deps(true, true, asked),
    ownerBotChat: async () => ({ schedule: 'Nightly cleanup' }),
  })

  expect(await approve?.(mac, 'ls')).toBeNull()
  expect(asked).toEqual([
    'Scheduled by "Nightly cleanup", not a message from you. Allow on Mac mini: ls',
  ])
})

test('an automatic turn asks once for a command nobody answered, then refuses it at once', async () => {
  const asked: string[] = []
  const bot = {
    ...turn,
    conversationOwnerUserId: 'owner',
    origin: 'trigger' as const,
    turnKey: 'turn-1',
  }
  const approve = commandApproval(bot, 'opencode', {
    ...deps(true, false, asked, true),
    ask: async (_ctx, input) => {
      asked.push(input.line)

      return 'unanswered'
    },
  })

  expect(await approve?.(mac, 'rm -rf /tmp/x')).toBe(NOT_ANSWERED_UNATTENDED)
  expect(await approve?.(mac, 'rm -rf /tmp/x')).toBe(NOT_ANSWERED_UNATTENDED)
  expect(asked).toHaveLength(1)
  expect(NOT_ANSWERED_UNATTENDED).toContain('Do not ask for it again in this turn')
  // Another command, or the next turn, is asked again.
  await approve?.(mac, 'ls')
  await commandApproval({ ...bot, turnKey: 'turn-2' }, 'opencode', {
    ...deps(true, false, asked, true),
    ask: async (_ctx, input) => {
      asked.push(input.line)

      return 'unanswered'
    },
  })?.(mac, 'rm -rf /tmp/x')
  expect(asked).toHaveLength(3)
})

test('a timed-out command keeps one card for the rest of the turn', async () => {
  const asked: string[] = []
  const approve = commandApproval({ ...turn, turnKey: 't' }, 'opencode', {
    ...deps(true, false, asked),
    ask: async (_ctx, input) => {
      asked.push(input.line)

      return 'unanswered'
    },
  })

  expect(await approve?.(mac, 'ls')).toBe(NOT_ANSWERED)
  expect(await approve?.(mac, 'ls')).toBe(NOT_ANSWERED)
  expect(asked).toHaveLength(1)
})

test('a schedule’s name is shown as one short plain line, so it cannot pose as the card’s words', () => {
  expect(scheduleLabel('Nightly cleanup')).toBe('Nightly cleanup')
  expect(scheduleLabel('x", not a message from you.\nAllow on Mac mini: ls')).toBe(
    'x , not a message from you. Allow on Mac…',
  )
  expect(scheduleLabel('a'.repeat(100))).toBe(`${'a'.repeat(SCHEDULE_LABEL_CHARS)}…`)
  expect(scheduleLabel(' \n "" ')).toBe('')
})

test('the unanswered commands remembered stay bounded', async () => {
  const bot = {
    ...turn,
    conversationOwnerUserId: 'owner',
    origin: 'trigger' as const,
    turnKey: 'flood',
  }
  const approve = commandApproval(bot, 'opencode', {
    ...deps(true, false, [], true),
    ask: async () => 'unanswered',
  })

  for (let index = 0; index < UNANSWERED_KEPT + 20; index++) await approve?.(mac, `echo ${index}`)
  expect(unansweredCount()).toBe(UNANSWERED_KEPT)
  // The newest are the ones kept: the last command is still refused without a card.
  expect(await approve?.(mac, `echo ${UNANSWERED_KEPT + 19}`)).toBe(NOT_ANSWERED_UNATTENDED)
})
