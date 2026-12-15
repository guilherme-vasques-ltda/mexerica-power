import { afterEach, expect, test } from 'bun:test'

import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'

import {
  bergaContinuity,
  bergaToolName,
  loadBergaContinuity,
  registerBergaOpenWork,
} from './history'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

const TEAM = 'team-a'

function berga(extra: Partial<AgentConversation> = {}): AgentConversation {
  return {
    sessionId: 'berga-chat',
    userId: 'owner',
    teamId: TEAM,
    title: 'BERGA',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    metadata: { source: 'agent.berga' },
    ...extra,
  }
}

const user = (id: string, text: string, metadata?: unknown, extra: unknown[] = []): UIMessage =>
  ({ id, role: 'user', metadata, parts: [{ type: 'text', text }, ...extra] }) as UIMessage
const assistant = (id: string, parts: unknown[]): UIMessage =>
  ({ id, role: 'assistant', parts }) as UIMessage
const upload = (fileName: string) => ({
  type: 'transfer-upload',
  groupId: 'a'.repeat(24),
  status: 'ready',
  files: [{ fileName, size: 10, status: 'ready' }],
})

/** A long coordination: intent, a correction, a file, a delegation, a question and its answer. */
function coordination(delegateType: string): UIMessage[] {
  return [
    user('m1', 'Check whether Aurora returned the contract and draft a reply, never send it.'),
    assistant('m2', [
      {
        type: delegateType,
        toolCallId: 'call-delegate',
        state: 'output-available',
        input: { steps: [{ botId: 'inbox', title: 'Find the signed contract', prompt: 'x' }] },
      },
      { type: 'text', text: 'Inbox is checking.' },
    ]),
    user('m3', 'Here is the old draft.', undefined, [upload('draft-v1.pdf')]),
    assistant('m4', [
      {
        type: 'tool-request_user_decision',
        toolCallId: 'card-tz',
        state: 'output-available',
        input: { question: 'Which time zone?', options: ['Brasília', 'Lisbon'] },
      },
    ]),
    user('m5', 'Brasília', { source: 'nuphos', requestId: 'card-tz', sentAt: '' }),
    assistant('m6', [
      { type: 'tool-berga_stop', toolCallId: 'call-stop', state: 'input-available', input: {} },
    ]),
    user('m7', 'Use the informal tone from now on.'),
    // Filler that pushes the first request out of the preamble's 32k budget.
    ...Array.from({ length: 40 }, (_, index) =>
      index % 2 === 0
        ? user(`f${String(index)}`, `follow-up ${'x'.repeat(1_200)}`)
        : assistant(`f${String(index)}`, [{ type: 'text', text: 'y'.repeat(1_200) }]),
    ),
    user('now', 'And the meeting?'),
  ]
}

afterEach(() => registerBergaOpenWork(null))

test('only BERGA’s own chat in the same team gets a continuity block', () => {
  const prior = [user('m1', 'Plan the week', undefined, [upload('plan.pdf')])]

  expect(bergaContinuity({ conversation: berga(), teamId: TEAM, prior })).toContain('plan.pdf')
  // Another team's request never reads this conversation, even by id.
  expect(bergaContinuity({ conversation: berga(), teamId: 'team-b', prior })).toBeNull()
  expect(
    bergaContinuity({ conversation: berga({ metadata: { source: 'app' } }), teamId: TEAM, prior }),
  ).toBeNull()
  // A same-named chat, a child thread or a channel is not BERGA.
  expect(
    bergaContinuity({ conversation: berga({ parentSessionId: 'p' }), teamId: TEAM, prior }),
  ).toBeNull()
  expect(
    bergaContinuity({ conversation: berga({ kind: 'channel' }), teamId: TEAM, prior }),
  ).toBeNull()
  expect(bergaContinuity({ conversation: null, teamId: TEAM, prior })).toBeNull()
})

test('a switch keeps intent, decisions, evidence and done actions the preamble budget drops', () => {
  const messages = coordination('tool-berga_delegate')
  const before = structuredClone(messages)
  const conversation = berga({
    inputRequests: [
      {
        id: 'card-send',
        category: 'approval',
        question: 'May I send the reply?',
        options: ['Send', 'Not yet'],
        askedAt: new Date(),
        status: 'open',
      },
    ],
  })
  const prior = messages.slice(0, -1)
  const continuity = bergaContinuity({ conversation, teamId: TEAM, prior })
  const preamble = previewHistoryPreamble(messages, null, false, 1, continuity) ?? ''

  // The native preamble alone has lost the first request in a long chat…
  expect(previewHistoryPreamble(messages, null, false, 1)).not.toContain('Aurora')
  // …and the continuity block brings it back with the latest correction.
  expect(preamble).toContain('Original request (message m1)')
  expect(preamble).toContain('never send it')
  expect(continuity).toContain('Use the informal tone from now on. (message m7)')
  // Turns the preamble already carries verbatim are not restated: no duplicated history.
  expect(continuity).not.toContain('message f38')
  // The open question is not asked again, the answered one stands.
  expect(continuity).toContain('May I send the reply? (options: Send | Not yet) (card card-send)')
  expect(continuity).toContain('Which time zone? → Brasília (card card-tz)')
  // The attachment is named as evidence, without pretending it is readable here.
  expect(continuity).toContain('draft-v1.pdf (message m3)')
  expect(continuity).toContain('may not be on this computer')
  // A completed delegation is never issued again; an interrupted stop is checked first.
  expect(continuity).toMatch(
    /never repeat them:\n- berga_delegate: Find the signed contract \(call call-delegate\)/u,
  )
  expect(continuity).toContain(
    'check with berga_overview before any retry:\n- berga_stop (call call-stop): no result was recorded',
  )
  // The block is prompt-only: the stored transcript is untouched and still whole.
  expect(messages).toEqual(before)
  expect(messages).toHaveLength(48)
  // The newest turns still come through as the native preamble renders them.
  expect(preamble).toContain('Recent turns:')
  expect(preamble.indexOf('Berga continuity')).toBeLessThan(preamble.indexOf('Recent turns:'))
})

test('Claude → Codex → Antigravity → Claude reads the same record from each tool-call shape', () => {
  // The same delegation as each provider's MCP call reaches the transcript.
  const shapes = [
    'tool-mcp__nuphos-tools__berga_delegate',
    'tool-berga_delegate',
    'tool-mcp.nuphos-tools.berga_delegate',
    'tool-berga_delegate',
  ]
  const blocks = shapes.map((shape) =>
    bergaContinuity({
      conversation: berga(),
      teamId: TEAM,
      prior: coordination(shape).slice(0, -1),
    }),
  )

  expect(new Set(blocks).size).toBe(1)
  // Deriving it again after every move adds nothing: no history piles up.
  expect(blocks[0]?.match(/berga_delegate/gu)).toHaveLength(1)
  expect(bergaToolName({ type: 'dynamic-tool', toolName: 'mcp__nuphos-tools__berga_stop' })).toBe(
    'berga_stop',
  )
})

test('delegated work still running is listed so a new provider follows it instead of redoing it', async () => {
  const seen: unknown[] = []

  registerBergaOpenWork((scope) => {
    seen.push(scope)

    return Promise.resolve({
      more: false,
      requests: [
        {
          id: 'req-1',
          originSessionId: 'berga-chat',
          status: 'running',
          title: 'Contract reply',
          steps: [
            { title: 'Find the contract', status: 'done' },
            { title: 'Pick two slots', status: 'running' },
          ],
        },
        { id: 'req-2', originSessionId: 'berga-chat', status: 'completed', title: 'Old' },
        { id: 'req-3', originSessionId: 'another-chat', status: 'running', title: 'Not here' },
      ],
    })
  })
  const block = await loadBergaContinuity({
    conversation: berga(),
    teamId: TEAM,
    prior: [user('m1', 'Reply to Aurora')],
  })

  expect(seen).toEqual([{ teamId: TEAM, userId: 'owner', sessionId: 'berga-chat' }])
  expect(block).toContain(
    '- Contract reply [running]: Find the contract [done]; Pick two slots [running] (request req-1)',
  )
  expect(block).not.toContain('req-2')
  expect(block).not.toContain('req-3')
})

test('a failing or slow work listing never fails the turn and never reads as “nothing open”', async () => {
  registerBergaOpenWork(() => Promise.reject(new Error('mongo down')))
  const failed = await loadBergaContinuity({
    conversation: berga(),
    teamId: TEAM,
    prior: [user('m1', 'Reply to Aurora')],
  })

  expect(failed).toContain('could not be listed just now')
  // Never settles, like a lookup stuck on an unreachable database.
  registerBergaOpenWork(() => new Promise<never>(Boolean))
  const started = Date.now()
  const slow = await loadBergaContinuity({
    conversation: berga(),
    teamId: TEAM,
    prior: [user('m1', 'Reply to Aurora')],
  })

  expect(Date.now() - started).toBeLessThan(3_000)
  expect(slow).toContain('could not be listed just now')
  // Another team's conversation is never even looked up.
  registerBergaOpenWork(() => {
    throw new Error('must not be called')
  })
  expect(
    await loadBergaContinuity({ conversation: berga(), teamId: 'team-b', prior: [] }),
  ).toBeNull()
})

test('a fresh BERGA chat with nothing to carry adds nothing', () => {
  expect(bergaContinuity({ conversation: berga(), teamId: TEAM, prior: [] })).toBeNull()
  expect(previewHistoryPreamble([user('now', 'hi')], null, false, 1, null)).toBeNull()
})

test('the block stays bounded however long the coordination ran', () => {
  const prior = Array.from({ length: 200 }, (_, index) =>
    user(`u${String(index)}`, `request ${String(index)} ${'z'.repeat(3_000)}`, undefined, [
      upload(`file-${String(index)}.png`),
    ]),
  )
  const block = bergaContinuity({ conversation: berga(), teamId: TEAM, prior }) ?? ''

  expect(block.length).toBeLessThanOrEqual(8_000)
  expect(block).toContain('(188 older entries left out)')
  expect(block).toContain('file-199.png')
})

test.each([5, 10])('keeps all %i work references and safety facts in a long chat', (count) => {
  const prior = coordination('tool-berga_delegate').slice(0, -1)

  prior.push(
    user('correction', 'Lisbon instead', { source: 'nuphos', requestId: 'card-tz' }),
    ...Array.from({ length: 200 }, (_, index) => user(`extra-${String(index)}`, 'z'.repeat(400))),
  )
  const openWork = Array.from({ length: count }, (_, index) => ({
    id: `open-${String(index)}`,
    status: 'running',
    paused: index > 4,
    title: 'x'.repeat(120),
    steps: Array.from({ length: 6 }, () => ({ title: 'y'.repeat(120), status: 'pending' })),
  }))
  const text = bergaContinuity({
    conversation: berga({
      inputRequests: [
        {
          id: 'question-1',
          category: 'approval',
          question: 'Share the draft?',
          askedAt: new Date(0),
          status: 'open',
        },
      ],
    }),
    prior,
    teamId: TEAM,
    openWork,
  })!

  expect(text.length).toBeLessThanOrEqual(8_000)
  for (const request of openWork) expect(text).toContain(`(request ${request.id})`)
  if (count > 5) expect(text).toMatch(/paused.*\(request open-5\)/u)
  expect(text).toContain('Share the draft?')
  expect(text).toContain('Lisbon instead (card card-tz)')
  expect(text).toContain('never repeat them')
  expect(text).toContain('no result was recorded')
})

test('Antigravity is declared unsupported for import, not imported partly', async () => {
  const { BERGA_HISTORY_IMPORT_SOURCES } = await import('./history')

  expect(
    BERGA_HISTORY_IMPORT_SOURCES.filter((entry) => entry.supported).map((e) => e.source),
  ).toEqual(['claude-code', 'codex'])
  expect(
    BERGA_HISTORY_IMPORT_SOURCES.find((entry) => entry.source === 'antigravity'),
  ).toMatchObject({
    supported: false,
    reason: 'no_documented_history_format',
  })
})
