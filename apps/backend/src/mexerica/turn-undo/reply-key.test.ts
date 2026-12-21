import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { mexericaBotCapabilities } from '@/mexerica/default-model/apply'
import { normalizeTranscriptMessages, uiMessagesToTranscript } from '@/routes/agent/transcript'

import { turnUndoCapabilities } from './meta'
import { TURN_PART, runTurnKey, withRunTurnKey, withoutTurnParts } from './reply-key'

import type { UIMessage } from 'ai'

// What the Desktop reads (apps/desktop/shared/mexerica/turn-undo-reply.fixture.json).
const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dir, '../../../../desktop/shared/mexerica/turn-undo-reply.fixture.json'),
    'utf8',
  ),
) as {
  capabilities: { turnUndo: number }
  reply: { id: string; role: 'assistant'; parts: { type: string; data?: unknown }[] }
}
const scope = { sessionId: 'conversation-1', userId: 'user-1' }
const free = () => Promise.resolve(false)
const reply = (id: string, parts: unknown[] = [{ type: 'text', text: 'Done.' }]) => ({
  id,
  role: 'assistant' as const,
  parts,
})
const keysIn = (messages: { parts: unknown[] }[]) =>
  messages.flatMap((message) =>
    message.parts.flatMap((part) =>
      (part as { type?: string }).type === TURN_PART
        ? [(part as { data: { turnKey: string } }).data.turnKey]
        : [],
    ),
  )

describe('runTurnKey', () => {
  test('one key per run, made by the server and never from the request', () => {
    const run = { streamId: 'stream-1', trace: { requestId: 'chosen-by-client' } }
    const other = { streamId: 'stream-2', trace: { requestId: 'chosen-by-client' } }
    const key = runTurnKey(run)

    expect(key).toMatch(/^[0-9a-f-]{36}$/u)
    expect(runTurnKey(run)).toBe(key)
    expect(runTurnKey(other)).not.toBe(key)
    expect(key).not.toContain('chosen-by-client')
  })
})

describe('withRunTurnKey', () => {
  test('stores the key the prompt carried on the run’s reply, in the shape the Desktop reads', async () => {
    const run = { streamId: fixture.reply.id }
    const key = runTurnKey(run)
    const [user, stored] = await withRunTurnKey(
      run,
      scope,
      [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'go' }] }, reply(run.streamId)],
      free,
    )

    expect(user?.parts).toEqual([{ type: 'text', text: 'go' }])
    expect(stored?.parts).toEqual([
      { type: 'text', text: 'Done.' },
      { ...fixture.reply.parts[1], data: { turnKey: key } },
    ])
    expect(fixture.reply.parts[1]?.type).toBe(TURN_PART)
  })

  test('stores it once: a second reply of the same run gets none', async () => {
    const run = { streamId: 'stream-once' }

    runTurnKey(run)
    expect(keysIn(await withRunTurnKey(run, scope, [reply(run.streamId)], free))).toHaveLength(1)
    expect(keysIn(await withRunTurnKey(run, scope, [reply(run.streamId)], free))).toEqual([])
  })

  test('a run that started no round stores no key', async () => {
    const run = { streamId: 'stream-adopted' }

    expect(await withRunTurnKey(run, scope, [reply(run.streamId)], free)).toEqual([
      reply(run.streamId),
    ])
  })

  test('no key when the reply’s id already names a stored message, and the key is spent', async () => {
    const run = { streamId: 'stream-taken' }
    const asked: string[] = []

    runTurnKey(run)
    const messages = await withRunTurnKey(run, scope, [reply(run.streamId)], (_scope, id) => {
      asked.push(id)

      return Promise.resolve(true)
    })

    expect(asked).toEqual([run.streamId])
    expect(keysIn(messages)).toEqual([])
    expect(keysIn(await withRunTurnKey(run, scope, [reply(run.streamId)], free))).toEqual([])
  })

  test('no key when two messages of the batch share the reply’s id', async () => {
    const run = { streamId: 'stream-twice' }

    runTurnKey(run)
    expect(
      keysIn(await withRunTurnKey(run, scope, [reply(run.streamId), reply(run.streamId)], free)),
    ).toEqual([])
  })

  test('no key when the store cannot say whether the id is taken', async () => {
    const run = { streamId: 'stream-unknown' }

    runTurnKey(run)
    expect(
      keysIn(
        await withRunTurnKey(run, scope, [reply(run.streamId)], () =>
          Promise.reject(new Error('down')),
        ),
      ),
    ).toEqual([])
  })
})

describe('parts from outside', () => {
  const forged = { type: TURN_PART, data: { turnKey: 'someone-else' } }

  test('withoutTurnParts drops the key a client or the agent wrote', () => {
    expect(withoutTurnParts([{ type: 'text', text: 'hi' }, forged])).toEqual([
      { type: 'text', text: 'hi' },
    ])
  })

  test('a turn’s messages and its agent’s parts lose a key they carry', async () => {
    const run = { streamId: 'stream-honest' }
    const key = runTurnKey(run)
    const messages = await withRunTurnKey(
      run,
      scope,
      uiMessagesToTranscript([
        { id: 'old-reply', role: 'assistant', parts: [forged] },
        { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'go' }, forged] },
        reply(run.streamId, [{ type: 'text', text: 'Done.' }, forged]) as UIMessage,
      ] as UIMessage[]),
      free,
    )

    expect(keysIn(messages)).toEqual([key])
    expect(keysIn(messages.slice(-1))).toEqual([key])
  })

  test('a transcript a client puts loses a key it carries', () => {
    const [message] = normalizeTranscriptMessages([
      { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'hi' }, forged] },
    ])

    expect(message?.parts).toEqual([{ type: 'text', text: 'hi' }])
  })
})

describe('the announcement', () => {
  test('turnUndo 2: each round’s key is the server’s, on its reply', () => {
    expect(turnUndoCapabilities()).toEqual(fixture.capabilities)
    expect(mexericaBotCapabilities()).toMatchObject(fixture.capabilities)
  })
})
