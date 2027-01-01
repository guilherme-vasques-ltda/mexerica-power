// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { expect, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-metadata'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { connect, promptId, update } from '@/mexerica/turn-guards/scripted-runtime'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { FakeSocket } from '@/mexerica/turn-guards/scripted-runtime'
import type { UIMessage } from 'ai'

type Script = (send: (body: Record<string, unknown>) => void) => void | Promise<void>

const userId = 'user-repeat'
const teamId = 'team-repeat'
const sessionId = 'conv-repeat'
const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'fixture-key' }
const messages: UIMessage[] = [
  { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Check the records' }] },
]
const triggerId = '69773aa32f17620179315398'
const routine = {
  ...messages[0]!,
  metadata: systemSender(
    `trigger:${triggerId}`,
    'Record check',
    `/teams/${teamId}/triggers/${triggerId}`,
  ),
}
const delegation = {
  ...messages[0]!,
  metadata: {
    version: 1,
    source: 'agent.thread',
    sender: { type: 'agent', id: 'sender-session', displayName: 'Dispatch' },
    sourceSessionId: 'sender-session',
    sentAt: '2026-12-15T00:00:00Z',
  } satisfies MessageMetadata,
}
const decision = {
  ...messages[0]!,
  id: 'decision-1',
  metadata: { ...systemSender('nuphos:decision', 'Nuphos'), answeredCard: { options: [['Yes']] } },
}
const failure = 'A stable failure containing private fixture data.'
const done = () => Promise.resolve()
let script: Script
let sent: FakeSocket['sent']
let carried: PendingUserMessage[] = []

useDb({
  db: () => ({
    collection: () => ({
      updateOne: done,
      findOne: () => Promise.resolve(null),
      find: () => ({ toArray: () => Promise.resolve([]) }),
    }),
  }),
})
useAgentDb({ getConversationBySessionId: () => Promise.resolve(null) })
useAgentTranscript({ persistAcceptedConversationTurn: () => Promise.resolve({ isNew: false }) })
useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: 'Check the records',
      freshSessionMessage: () => 'Check the records',
      carried,
      openPromptSuggestion: done,
      clearActiveTurn: done,
    }),
})
useChatPreviewFinish({
  finishPreviewTurn: ({ onRuntimeComplete }) => {
    onRuntimeComplete?.()

    return Promise.resolve()
  },
})
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () => Promise.resolve({ runtime: 'claude-code', endpoint }),
  runClaudeCodePreviewPrompt: async (args) => {
    const { client, socket } = await connect({
      promptTimeoutMs: 2000,
      promptProgressTimeoutMs: 2000,
    })
    const prompting = client.prompt(sessionId, args.message, args.onTextDelta, args.onAgentUpdate)

    try {
      const id = await promptId(socket)

      await script((body) => socket.receive(update(sessionId, body)))
      socket.receive(
        update(sessionId, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Still running.' },
        }),
      )
      socket.receive({ jsonrpc: '2.0', id, result: { stopReason: 'end_turn' } })
      sent = socket.sent

      return await prompting
    } finally {
      client.close()
    }
  },
})

const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { createAgentRun } = await import('./run-registry')
const { runAgentForTrigger } = await import('./trigger-run')

function framesFrom(raw: string[]) {
  return raw.map((line) => JSON.parse(line.slice('data: '.length)) as Record<string, unknown>)
}

async function headless(
  source: string,
  updates: Script,
  input: UIMessage[] = [source === 'agent.thread' ? delegation : routine],
  queued: PendingUserMessage[] = [],
) {
  script = updates
  carried = queued
  const frames: string[] = []
  let closed = false
  const outcome = await runAgentForTrigger({
    source,
    origin: source === 'agent.resource' ? 'trigger' : 'user',
    userId,
    teamId,
    sessionId,
    messages: input,
    firstMessage: 'Check the records',
    frameSink: {
      frame: (raw) => frames.push(raw),
      done: () => {
        closed = true
      },
    },
  })

  // A turn that asked for an approval did not run to its end.
  expect(outcome).toEqual({
    status: 'completed',
    finishReason: 'stop',
    ...(frames.some((raw) => raw.includes('tool-approval-request')) ? {} : { ranToEnd: true }),
  })
  expect(closed).toBe(true)
  expect(sent.some((raw) => raw.includes('session/cancel'))).toBe(false)
  const parsed = framesFrom(frames)

  expect(parsed).toContainEqual(
    expect.objectContaining({ type: 'text-delta', delta: 'Still running.' }),
  )

  return parsed
}

const notices = (frames: Record<string, unknown>[]) =>
  frames
    .filter((frame) => frame.type === 'atlas-turn-guard' && frame.guard === 'repeat')
    .map(({ emittedAt: _time, ...frame }) => frame)

const warning = (i: number) => ({
  type: 'atlas-turn-guard',
  guard: 'repeat',
  toolCallId: `call-${String(i)}`,
  count: i,
})
const start = (i: number, args: unknown = { query: i }) => ({
  sessionUpdate: 'tool_call',
  toolCallId: `call-${String(i)}`,
  title: 'mcp__records__search',
  status: 'pending',
  rawInput: args,
})
const result = (i: number, rawOutput: unknown = failure, status = 'failed') => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: `call-${String(i)}`,
  status,
  rawOutput,
})
const sequence = (send: Parameters<Script>[0], count: number, args?: unknown) => {
  for (let i = 1; i <= count; i++) {
    send(start(i, args))
    send(result(i))
  }
}

test('a routine warns once after three of 25 distinct calls return the same failure', async () => {
  const frames = await headless('agent.resource', (send) => {
    // The prompt RPC itself can be pending throughout an ordinary active turn.
    send({
      sessionUpdate: 'runtime_state',
      snapshot: { state: 'active', epoch: 'fixture', revision: 1, requestPending: true },
    })
    sequence(send, 25)
  })

  expect(notices(frames)).toEqual([warning(3)])
  expect(JSON.stringify(notices(frames))).not.toContain(failure)
})

test('a repeated input can still be part of the next three distinct failures', async () => {
  const frames = await headless('agent.resource', (send) => {
    for (const [index, query] of ['A', 'B', 'A', 'C'].entries()) {
      send(start(index + 1, { query }))
      send(result(index + 1))
    }
  })

  expect(notices(frames)).toEqual([{ ...warning(4), count: 3 }])
})

test('only consecutive failed calls can fill the three-input window', async () => {
  for (const queries of [
    ['A', 'B', 'A', 'B'],
    ['A', 'B', 'B', 'C'],
    ['A', 'B', 'success', 'C', 'D'],
  ]) {
    const frames = await headless('agent.resource', (send) => {
      for (const [index, query] of queries.entries()) {
        send(start(index + 1, { query }))
        send(query === 'success' ? result(index + 1, 'ok', 'completed') : result(index + 1))
      }
    })

    expect(notices(frames)).toEqual([])
  }
})

test('a delegation warns once while ignoring repeated updates of a call', async () => {
  const frames = await headless('agent.thread', (send) => {
    for (let i = 1; i <= 7; i++) {
      send(start(i, {}))
      send({ ...start(i), sessionUpdate: 'tool_call_update' })
      send({ ...start(i), sessionUpdate: 'tool_call_update', status: 'in_progress' })
      send(result(i))
      send(result(i))
    }
  })

  expect(notices(frames)).toEqual([warning(3)])
})

test('identical inputs still warn at calls three and six', async () => {
  const frames = await headless('agent.resource', (send) => sequence(send, 7, { query: 'same' }))

  expect(notices(frames)).toEqual([warning(3), warning(6)])
})

test('different polling results and successful pages do not extend a failure sequence', async () => {
  const frames = await headless('agent.resource', (send) => {
    for (let i = 1; i <= 9; i++) {
      send(start(i))
      send(result(i, i % 3 === 0 ? { progress: i } : failure))
    }
    for (let i = 10; i <= 15; i++) {
      send(start(i, { cursor: `page-${String(i)}` }))
      send(result(i, { items: [], nextCursor: `page-${String(i + 1)}` }, 'completed'))
    }
  })

  expect(notices(frames)).toEqual([])
})

test('overlapping sibling calls do not count as consecutive retries', async () => {
  const frames = await headless('agent.thread', (send) => {
    send(start(1))
    send(result(1))
    for (const i of [2, 3, 4]) send(start(i))
    for (const i of [3, 4, 2]) send(result(i))
    for (const i of [5, 6]) {
      send(start(i))
      send(result(i))
    }
  })

  expect(notices(frames)).toEqual([])
})

test('an approval card ends unattended observation for that turn', async () => {
  const frames = await headless('agent.thread', async (send) => {
    sequence(send, 2)
    await publishPreviewFrame(
      { userId, sessionId },
      { type: 'tool-approval-request', approvalId: 'wait-1' },
    )
    for (const i of [3, 4, 5]) {
      send(start(i))
      send(result(i))
    }
  })

  expect(frames).toContainEqual(expect.objectContaining({ type: 'tool-approval-request' }))
  expect(notices(frames)).toEqual([])
})

test('an interactive prompt keeps only the original identical-input warning', async () => {
  script = (send) => {
    sequence(send, 7)
    for (let i = 8; i <= 10; i++) send(start(i, { query: 'same' }))
  }
  const run = createAgentRun(userId, sessionId, 'stream-interactive-repeat')

  await runClaudeCodePreviewChatTurn({
    run,
    sessionId,
    teamId,
    userId,
    messages,
    firstMessage: 'Check the records',
    endpoint,
    locale: 'en-US',
    origin: 'user',
    humanTurn: true,
  })

  expect(notices(framesFrom(run.frames))).toEqual([{ ...warning(10), count: 3 }])
})

// claude-agent-acp 0.74.0 with OpenAB's terminal_output capability.
const bashContent = (i: number) => [{ type: 'terminal', terminalId: `call-${String(i)}` }]
const bashStart = (i: number) => ({
  ...start(i, { command: `check record-${String(i)}` }),
  title: `check record-${String(i)}`,
  kind: 'execute',
  content: bashContent(i),
  _meta: { claudeCode: { toolName: 'Bash' }, terminal_info: { terminal_id: `call-${String(i)}` } },
})
const bashOutput = (i: number, data = failure) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: `call-${String(i)}`,
  _meta: { terminal_output: { terminal_id: `call-${String(i)}`, data } },
})
const bashExit = (i: number, code = 1, status = 'failed') => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: `call-${String(i)}`,
  content: bashContent(i),
  status,
  _meta: {
    claudeCode: { toolName: 'Bash' },
    terminal_exit: { terminal_id: `call-${String(i)}`, exit_code: code, signal: null },
  },
})

test('five distinct Claude Code Bash calls emit one warning on the third terminal failure', async () => {
  const frames = await headless('agent.resource', (send) => {
    for (let i = 1; i <= 5; i++) {
      send(bashStart(i))
      send(bashOutput(i))
      send(bashExit(i))
      send(bashExit(i))
    }
  })

  expect(notices(frames)).toEqual([warning(3)])
  expect(JSON.stringify(frames)).not.toContain(failure)
  expect(JSON.stringify(frames)).not.toContain('outputDigest')
  expect(JSON.stringify(frames)).not.toContain('bashTerminal')
})

test('Bash needs matching exit codes and complete terminal output', async () => {
  const frames = await headless('agent.resource', (send) => {
    const phases: ((i: number) => void)[] = [
      (i) => {
        send(bashOutput(i))
        send(bashExit(i, i))
      },
      (i) => {
        send(bashOutput(i, `Poll ${String(i)}`))
        send(bashExit(i))
      },
      (i) => {
        send(bashOutput(i))
        send(bashExit(i, 0, 'completed'))
      },
      (i) => {
        send(
          bashOutput(
            i,
            `${failure}\n[Output truncated (70000 bytes total): full output saved to /tmp/log]`,
          ),
        )
        send(bashExit(i))
      },
      (i) => {
        send(bashOutput(i, failure.repeat(4096)))
        send(bashExit(i))
      },
      (i) => {
        send(bashOutput(i))
        send({
          sessionUpdate: 'tool_call_update',
          toolCallId: `call-${String(i)}`,
          _meta: { terminal_output_delta: { terminal_id: `call-${String(i)}`, data: failure } },
        })
        send(bashExit(i))
      },
      (i) => {
        send({
          ...bashOutput(i),
          _meta: { terminal_output: { terminal_id: 'other-terminal', data: failure } },
        })
        send(bashExit(i))
      },
      (i) => {
        // The text fallback without terminal evidence is outside Bash coverage.
        send(result(i))
      },
    ]

    for (const [phase, finish] of phases.entries()) {
      for (let offset = 1; offset <= 3; offset++) {
        const i = phase * 3 + offset

        send(bashStart(i))
        finish(i)
      }
    }

    // Three equally failing terminals in flight together are siblings.
    for (const i of [25, 26, 27]) send(bashStart(i))
    for (const i of [25, 26, 27]) {
      send(bashOutput(i))
      send(bashExit(i))
    }
  })

  expect(notices(frames)).toEqual([])
})

test('Codex MCP keeps one identity and treats explicit MCP errors as failed calls', async () => {
  const frames = await headless('agent.thread', (send) => {
    for (let i = 1; i <= 3; i++) {
      const wrapped = {
        server: 'records',
        tool: 'search',
        arguments: { query: i, label: `Record ${String(i)}` },
      }

      send({ ...start(i, wrapped), title: 'mcp.records.search' })
      send({
        ...result(
          i,
          { result: { isError: true, content: [{ type: 'text', text: failure }] }, error: null },
          'completed',
        ),
        rawInput: wrapped,
      })
    }
  })

  expect(notices(frames)).toEqual([warning(3)])
})

test('ambiguous and partial outputs never stand in for complete failures', async () => {
  const frames = await headless('agent.resource', (send) => {
    for (let i = 1; i <= 3; i++) {
      send(start(i))
      send({
        ...result(i),
        rawOutput: undefined,
        content: [{ type: 'content', content: { type: 'text', text: failure } }],
      })
    }
    for (let i = 4; i <= 6; i++) {
      send(start(i))
      send(result(i, { progress: i }, 'in_progress'))
      send(result(i))
    }
    for (let i = 7; i <= 9; i++) {
      send({ ...start(i), status: 'failed', rawOutput: failure })
    }
  })

  expect(notices(frames)).toEqual([])
})

test('a human decision in a runtime snapshot disables the new warning', async () => {
  const frames = await headless('agent.thread', (send) => {
    send({
      sessionUpdate: 'runtime_state',
      snapshot: {
        state: 'active',
        epoch: 'fixture',
        revision: 1,
        requests: [{ waitId: 'w1', kind: 'agent-permission', createdAt: 0 }],
      },
    })
    sequence(send, 5)
  })

  expect(frames).toContainEqual(expect.objectContaining({ type: 'runtime-state' }))
  expect(notices(frames)).toEqual([])
})

test('interactive channel input and user steering stay outside unattended detection', async () => {
  const humanInput: UIMessage[] = [
    {
      ...messages[0]!,
      metadata: {
        version: 1,
        source: 'nuphos',
        sentAt: '2026-12-15T00:00:00Z',
        sender: { type: 'user', id: userId, displayName: 'Human' },
      },
    },
  ]
  const mixed = await headless('agent.thread', (send) => sequence(send, 7), [
    delegation,
    ...humanInput,
  ])
  const steered = await headless('agent.resource', (send) => {
    send({ sessionUpdate: 'steering_message', id: 'm2', text: 'Change direction' })
    sequence(send, 7)
  })

  expect(notices(mixed)).toEqual([])
  expect(notices(steered)).toEqual([])
})

test('decision answers and unproven resource input keep only the original warning', async () => {
  const assisted = { ...messages[0]!, metadata: systemSender('berga-autopilot:assisted', 'Berga') }

  for (const input of [[decision], [routine, decision], messages, [assisted]]) {
    const frames = await headless(
      'agent.resource',
      (send) => {
        sequence(send, 5)
        for (let i = 6; i <= 8; i++) send(start(i, { query: 'identical' }))
      },
      input,
    )

    expect(notices(frames)).toEqual([{ ...warning(8), count: 3 }])
  }
})

test('scheduled reminders and automatic deliveries qualify as unattended turns', async () => {
  for (const sender of [`scheduled-work:${triggerId}`, 'berga-autopilot:auto']) {
    const input = { ...messages[0]!, metadata: systemSender(sender, 'Scheduled work') }
    const frames = await headless('agent.resource', (send) => sequence(send, 5), [input])

    expect(notices(frames)).toEqual([warning(3)])
  }
})

test('a human decision drained into a routine prompt keeps observation off', async () => {
  const frames = await headless(
    'agent.resource',
    (send) => sequence(send, 5),
    [routine],
    [
      {
        id: decision.id,
        source: 'agent.resource',
        metadata: decision.metadata,
        renderedText: 'The person answered Yes.',
        receivedAt: decision.metadata.sentAt,
      },
    ],
  )

  expect(notices(frames)).toEqual([])
})

test('the queued batch keeps observation when a trigger picks up a delegation', async () => {
  const frames = await headless(
    'agent.resource',
    (send) => sequence(send, 5),
    [routine],
    [
      {
        id: 'queued-delegation',
        source: 'agent.thread',
        metadata: delegation.metadata,
        renderedText: 'Check the records on behalf of Dispatch.',
        receivedAt: delegation.metadata.sentAt,
      },
    ],
  )

  expect(notices(frames)).toEqual([warning(3)])
})

test('large raw MCP results are outside repeated-failure observation', async () => {
  const frames = await headless('agent.resource', (send) => {
    const raw = { error: { text: failure.repeat(4096) } }

    for (let i = 1; i <= 3; i++) {
      send(start(i))
      send(result(i, raw))
    }
  })

  expect(notices(frames)).toEqual([])
})

test('two completed turns on the same conversation cannot share a failure streak', async () => {
  for (let turn = 0; turn < 2; turn++) {
    const frames = await headless('agent.resource', (send) => {
      for (const i of [1, 2]) {
        const input = turn * 2 + i

        send(start(input))
        send(result(input))
      }
    })

    expect(notices(frames)).toEqual([])
  }
})
