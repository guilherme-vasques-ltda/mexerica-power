import { describe, expect, test } from 'bun:test'

import { verifyConversationChain } from '@/lib/journal'

import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'

import { AgentJournal, journalTurnTools } from './journal-capture'

import type { AgentJournalInit } from './journal-capture'
import type { JournalDoc } from '@/lib/journal'
import type { Collection } from 'mongodb'

// In-memory stand-in enforcing the journal's two unique indexes (kept local:
// production code must never depend on test doubles).
class FakeCollection {
  docs: JournalDoc[] = []
  failInserts = false

  async findOne(filter: Record<string, unknown>, options?: { sort?: { seq: number } }) {
    let rows = this.docs.filter((doc) =>
      Object.entries(filter).every(([key, value]) => {
        if (key === 'eventId' && typeof value === 'object' && value !== null) {
          const inList = (value as { $in?: string[] }).$in ?? []

          return inList.includes(doc.eventId)
        }

        return (doc as unknown as Record<string, unknown>)[key] === value
      }),
    )

    if (options?.sort?.seq === -1) rows = [...rows].sort((a, b) => b.seq - a.seq)

    return rows[0] ?? null
  }

  find(filter: Record<string, unknown>) {
    const inList = ((filter.eventId as { $in?: string[] }) ?? {}).$in ?? []
    const rows = this.docs.filter((doc) => inList.includes(doc.eventId))

    return { toArray: async () => rows }
  }

  async insertOne(doc: JournalDoc) {
    if (this.failInserts) throw new Error('mongo unavailable (simulated)')
    if (this.docs.some((d) => d.eventId === doc.eventId)) {
      throw Object.assign(new Error('E11000 event_id_unique'), {
        code: 11000,
        keyPattern: { eventId: 1 },
      })
    }
    if (this.docs.some((d) => d.sessionId === doc.sessionId && d.seq === doc.seq)) {
      throw Object.assign(new Error('E11000 session_seq_unique'), {
        code: 11000,
        keyPattern: { sessionId: 1, seq: 1 },
      })
    }
    this.docs.push(structuredClone(doc))

    return { insertedId: doc.eventId }
  }

  asCollection(): Collection<JournalDoc> {
    return this as unknown as Collection<JournalDoc>
  }
}

const turn = (
  fake: FakeCollection,
  plan: AgentJournalInit['resolveActivePlan'] = async () => null,
) => ({
  userId: 'user-1',
  teamId: 'team-1',
  conversationId: 'conv-1',
  requestId: 'req-1',
  streamId: 'stream-1',
  modelId: '',
  collection: fake.asCollection(),
  resolveActivePlan: plan,
})

/** One turn as the chat runs it: each ACP update goes to the stored steps, then to the journal. */
function runTurn(fake: FakeCollection, plan?: AgentJournalInit['resolveActivePlan']) {
  const log = createPreviewToolLog()
  const journal = journalTurnTools(turn(fake, plan), log.list)

  return {
    end: journal.end,
    acp(toolCallId: string, payload: Record<string, unknown>) {
      const update = parseToolUpdate(toolCallId, payload)

      if (update.kind !== 'tool') throw new Error('not a tool update')
      handlePreviewToolUpdate(() => {}, log, update)
      journal.tool(update)
    },
  }
}

const claude = (toolName: string) => ({ _meta: { claudeCode: { toolName } } })
const payloads = (fake: FakeCollection) =>
  fake.docs.map((doc): Record<string, unknown> => ({
    type: doc.type,
    ...(doc.payload as Record<string, unknown>),
  }))

describe('journalTurnTools', () => {
  test('a finished call is journaled as what was asked and how it ended', async () => {
    const fake = new FakeCollection()
    const run = runTurn(fake, async () => ({ planNumber: 7, approvedBy: 'user-2' }))

    run.acp('call-1', {
      sessionUpdate: 'tool_call',
      title: 'npm test',
      status: 'pending',
      rawInput: {},
      ...claude('Bash'),
    })
    // The kind does not replace the name the runtime gave.
    run.acp('call-1', {
      sessionUpdate: 'tool_call_update',
      kind: 'read',
      rawInput: { command: 'npm test' },
    })
    run.acp('call-1', {
      sessionUpdate: 'tool_call_update',
      status: 'completed',
      rawOutput: 'ok',
    })
    // A late copy of the same ending adds nothing.
    run.acp('call-1', { sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: 'ok' })
    await run.end()

    expect(payloads(fake)).toMatchObject([
      {
        type: 'tool_call_intent',
        toolName: 'Bash',
        inputRedacted: '{"command":"npm test"}',
        authorization: { kind: 'plan-approved', planNumber: 7, approvedBy: 'user-2' },
      },
      { type: 'tool_call_result', toolName: 'Bash', success: true, outputPreview: 'ok' },
    ])
    expect(fake.docs[0]).toMatchObject({
      sessionId: 'conv-1',
      actor: { userId: 'user-1', teamId: 'team-1' },
      session: { toolCallId: 'call-1' },
    })
    expect(verifyConversationChain(fake.docs).ok).toBe(true)
  })

  test('a call without a tool name is named by its kind, never by its title', async () => {
    const fake = new FakeCollection()
    const run = runTurn(fake)

    run.acp('call-1', {
      sessionUpdate: 'tool_call',
      title: 'cat salaries.csv',
      kind: 'execute',
      rawInput: { command: 'cat salaries.csv' },
    })
    run.acp('call-1', { sessionUpdate: 'tool_call_update', status: 'failed' })
    run.acp('call-2', {
      sessionUpdate: 'tool_call',
      title: 'salaries',
      status: 'completed',
      rawInput: { q: 'salaries' },
      rawOutput: '',
    })
    await run.end()

    expect(payloads(fake).map(({ toolName, success }) => [toolName, success])).toEqual([
      ['Bash', undefined],
      ['Bash', false],
      ['tool', undefined],
      ['tool', true],
    ])
  })

  test('a call still open when the turn ends stays on record with no result', async () => {
    const fake = new FakeCollection()
    const run = runTurn(fake)

    run.acp('call-1', {
      sessionUpdate: 'tool_call',
      title: 'Write a.txt',
      rawInput: { file_path: 'a.txt' },
      ...claude('Write'),
    })
    await run.end()
    expect(payloads(fake).map(({ type }) => type)).toEqual(['tool_call_intent'])

    // Its answer reaches the replica that took the turn over, under the same turn id.
    const next = runTurn(fake)

    next.acp('call-1', {
      sessionUpdate: 'tool_call_update',
      status: 'completed',
      rawOutput: 'ok',
      ...claude('Write'),
    })
    await next.end()

    expect(payloads(fake).map(({ type }) => type)).toEqual(['tool_call_intent', 'tool_call_result'])
    expect(verifyConversationChain(fake.docs).ok).toBe(true)
  })

  test('keys are masked, also one that crosses the size limit, and long inputs are cut', async () => {
    const fake = new FakeCollection()
    const run = runTurn(fake)
    const key = ['ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'].join('')
    const call = (id: string, command: string) => {
      run.acp(id, {
        sessionUpdate: 'tool_call',
        title: 'x',
        status: 'completed',
        rawInput: { command },
        rawOutput: `${'y'.repeat(380)} ${key}`,
        ...claude('Bash'),
      })
    }

    call('call-1', `echo ${key}`)
    call('call-2', `${'x '.repeat(1985)}${key} ${'z '.repeat(9000)}`)
    await run.end()

    expect(JSON.stringify(fake.docs)).not.toContain(key.slice(0, 12))
    const [short, , long] = payloads(fake)

    expect(short!.redactionCount).toBe(1)
    expect(short!.inputHmac).toMatch(/^[a-f0-9]{64}$/)
    expect(String(long!.inputRedacted)).toHaveLength(4000)
    expect(long!.inputTruncated).toBe(true)
  })

  test('a journal that cannot be written, or a failed plan lookup, never breaks the turn', async () => {
    const down = new FakeCollection()

    down.failInserts = true
    const lost = runTurn(down)

    lost.acp('call-1', {
      sessionUpdate: 'tool_call',
      title: 'a',
      status: 'completed',
      rawOutput: 1,
    })
    await lost.end()
    expect(down.docs).toEqual([])

    const fake = new FakeCollection()
    const run = runTurn(fake, async () => {
      throw new Error('plans unavailable')
    })

    run.acp('call-1', { sessionUpdate: 'tool_call', title: 'a', status: 'completed', rawOutput: 1 })
    await run.end()
    expect(payloads(fake)).toHaveLength(2)
    expect(payloads(fake)[0]).not.toHaveProperty('authorization')
  })
})

describe('AgentJournal', () => {
  test('plan decisions land on the chain; same-instance dedupes, re-approval after retry does not', async () => {
    const fake = new FakeCollection()
    const journal = new AgentJournal(turn(fake))
    const firstAt = '2026-07-07T00:00:00.000Z'

    await journal.planDecision({ planNumber: 251, decision: 'approved', decidedAt: firstAt })
    // Re-journal of the SAME decision instance (same decidedAt) dedupes.
    await journal.planDecision({ planNumber: 251, decision: 'approved', decidedAt: firstAt })
    expect(fake.docs.filter((d) => d.type === 'user_approval')).toHaveLength(1)

    // A retry clears+re-stamps approvedAt, so re-approval is a NEW authorization.
    await journal.planDecision({
      planNumber: 251,
      decision: 'approved',
      decidedAt: '2026-07-07T01:30:00.000Z',
    })
    const approvals = fake.docs.filter((d) => d.type === 'user_approval')

    expect(approvals).toHaveLength(2)
    expect(approvals[0]!.actor.userId).toBe('user-1')
    expect((approvals[0]!.payload as { planNumber: number }).planNumber).toBe(251)
    expect(verifyConversationChain(fake.docs).ok).toBe(true)
  })
})
