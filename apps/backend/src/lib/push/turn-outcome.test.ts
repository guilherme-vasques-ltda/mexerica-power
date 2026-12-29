// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { describe, expect, test } from 'bun:test'

import { classifyTurn, outcomeBody, plainText } from './turn-outcome'

const frame = (payload: Record<string, unknown>) => `data: ${JSON.stringify(payload)}\n\n`
const text = (delta: string) => frame({ type: 'text-delta', id: 't', delta })
const complete = frame({ type: 'atlas-turn-complete', finishReason: 'stop' })
const done = frame({ type: 'atlas-stream-done' })
const paused = (reason: string) => frame({ type: 'atlas-turn-paused', reason })

describe('classifyTurn', () => {
  test('a finished turn carries the text after its last tool call', () => {
    const frames = [
      text('Let me check. '),
      frame({ type: 'tool-input-start', toolCallId: 'c1', toolName: 'Terminal' }),
      frame({ type: 'tool-output-available', toolCallId: 'c1' }),
      text('The cache is '),
      text('**1.2 GB**.'),
      complete,
      done,
    ]

    const outcome = classifyTurn({ frames, aborted: false })

    expect(outcome).toEqual({ kind: 'finished', text: 'The cache is **1.2 GB**.' })
    expect(outcomeBody(outcome!, null)).toBe('The cache is 1.2 GB.')
  })

  test('an approval gate names the tool it waits on', () => {
    const frames = [
      frame({ type: 'tool-input-start', toolCallId: 'c9', toolName: 'rm -rf /tmp/cache' }),
      frame({ type: 'tool-approval-request', toolCallId: 'c9', approvalId: 'a1' }),
      complete,
      done,
    ]

    const outcome = classifyTurn({ frames, aborted: false, awaitingAuthorization: true })

    expect(outcome).toEqual({ kind: 'approval', toolName: 'rm -rf /tmp/cache' })
    expect(outcomeBody(outcome!, null)).toBe('Waiting for your approval: rm -rf /tmp/cache')
  })

  test('a runtime parked on a plan is an approval, and the plan number wins the body', () => {
    const outcome = classifyTurn({
      frames: [complete, done],
      aborted: false,
      awaitingDecision: 'plan',
    })

    expect(outcome).toEqual({ kind: 'approval' })
    expect(outcomeBody(outcome!, 12)).toBe('Plan #12 is waiting for approval')
  })

  test('a client-tool handoff is not a stop', () => {
    expect(
      classifyTurn({ frames: [complete, done], aborted: false, awaitingDecision: 'client-tool' }),
    ).toBeNull()
  })

  test('a Task that wrote no answer, even when asked again, says so in the person’s language', () => {
    const noReply = { type: 'turn-interrupted', reason: 'error', message: 'x', code: 'no_reply' }
    const outcome = classifyTurn({ frames: [frame(noReply), complete, done], aborted: false })

    expect(outcome?.kind).toBe('failed')
    expect(outcomeBody(outcome!, null)).toBe('The agent finished without a text response.')
    expect(outcomeBody(outcome!, null, 'pt-BR')).toBe('O Agente terminou sem responder com texto.')
  })

  test('an error frame is a failure with its first line', () => {
    const frames = [
      text('Working'),
      frame({ type: 'error', errorText: 'Model provider unavailable\ncontext=phase=x' }),
      paused('stream-ended-without-result'),
      done,
    ]

    expect(classifyTurn({ frames, aborted: false })).toEqual({
      kind: 'failed',
      cause: 'Model provider unavailable',
    })
  })

  test('stalls and non-recoverable pauses fail; recoverable ones stay silent', () => {
    expect(classifyTurn({ frames: [paused('producer-stalled'), done], aborted: true })).toEqual({
      kind: 'failed',
      cause: 'The agent stopped before finishing this turn.',
    })
    expect(classifyTurn({ frames: [paused('content-filter'), done], aborted: false })?.kind).toBe(
      'failed',
    )
    for (const reason of ['model-silence', 'tool-execution-timeout', 'shutdown']) {
      expect(classifyTurn({ frames: [paused(reason), done], aborted: false })).toBeNull()
    }
  })

  test('a user stop stays silent', () => {
    const frames = [text('Half an answer'), paused('stream-ended-without-result'), done]

    expect(classifyTurn({ frames, aborted: true })).toBeNull()
  })

  test('a run with no terminal frame is not a stop', () => {
    expect(classifyTurn({ frames: [text('partial')], aborted: false })).toBeNull()
  })
})

describe('outcomeBody', () => {
  test('falls back when a finished turn said nothing', () => {
    expect(outcomeBody({ kind: 'finished', text: '' }, null)).toBe(
      'The agent finished without a text response.',
    )
  })

  // MEP-402: server-built push copy follows the account language; the agent's
  // own text passes through as written.
  test('says the approval and pause templates in the person language', () => {
    expect(outcomeBody({ kind: 'approval', toolName: 'Bash' }, null, 'pt-BR')).toBe(
      'Esperando a sua aprovação',
    )
    expect(outcomeBody({ kind: 'approval', toolName: 'Bash' }, null, 'en')).toBe(
      'Waiting for your approval: Bash',
    )
    expect(
      outcomeBody(
        { kind: 'failed', cause: 'The agent reached its output limit before finishing.' },
        null,
        'pt-BR',
      ),
    ).toBe('O Agente atingiu o limite de resposta antes de terminar.')
    expect(outcomeBody({ kind: 'finished', text: 'Pronto.' }, null, 'pt-BR')).toBe('Pronto.')
    expect(outcomeBody({ kind: 'finished', text: '' }, 3, 'pt-BR')).toBe(
      'O plano #3 está esperando aprovação',
    )
  })

  test('truncates long answers', () => {
    const body = outcomeBody({ kind: 'finished', text: 'x'.repeat(500) }, null)

    expect(body).toHaveLength(201)
    expect(body.endsWith('…')).toBe(true)
  })
})

describe('plainText', () => {
  test('drops markdown syntax', () => {
    expect(
      plainText('# Title\n- see [docs](https://x.io)\n```ts\nconst a = 1\n```\n> _done_'),
    ).toBe('Title see docs (code) done')
  })

  test('keeps underscores inside a word', () => {
    expect(plainText('Set `NUPHOS_AGENT_HOME` to _your_ __home__')).toBe(
      'Set NUPHOS_AGENT_HOME to your home',
    )
  })

  test('keeps a lone tilde and drops only the strikethrough pair', () => {
    expect(plainText('Copy ~/a and~/b, about ~3 GB.\n\nThe ~~old~~ plan ends.')).toBe(
      'Copy ~/a and~/b, about ~3 GB. The old plan ends.',
    )
    expect(plainText('Down from ~~4 GB~~ to ~3 GB')).toBe('Down from 4 GB to ~3 GB')
    expect(plainText('The ~~old plan')).toBe('The old plan')
    expect(plainText('Run\n~~~sh\nnpm i\n~~~\ndone')).toBe('Run (code) done')
  })

  test('takes ~~~ as a fence only at a line start', () => {
    expect(plainText('x ~~~~y~~~~ z')).toBe('x ~~~~y~~~~ z')
    expect(plainText('Done~~~ The deploy is live')).toBe('Done~~~ The deploy is live')
    expect(plainText('好的~~~ 已經幫你部署完成了')).toBe('好的~~~ 已經幫你部署完成了')
    expect(plainText('Range 1~~~3')).toBe('Range 1~~~3')
    expect(plainText('Run\n~~~~sh\nnpm i\n~~~~\ndone')).toBe('Run (code) done')
  })

  test('drops a code block or link URL that a cut left open', () => {
    expect(plainText('Run\n```sh\nnpm i')).toBe('Run (code)')
    expect(plainText('Run\n~~~sh\nnpm i')).toBe('Run (code)')
    expect(plainText('See [docs](https://x.io/do')).toBe('See docs')
  })
})

test('an explicit final text block replaces earlier commentary for notification classification', () => {
  const outcome = classifyTurn({
    aborted: false,
    frames: [
      text('Progress already delivered.'),
      frame({ type: 'text-start', messageId: 'final', phase: 'final_answer' }),
      text('_(no '),
      text('response)_'),
      complete,
    ],
  })

  expect(outcome).toEqual({ kind: 'finished', text: '' })
})
test('a literal mention of no response inside a real answer is retained', () => {
  expect(
    classifyTurn({
      aborted: false,
      frames: [text('The error says (no response); retry later.'), complete],
    }),
  ).toEqual({ kind: 'finished', text: 'The error says (no response); retry later.' })
})

test('a final text-start with zero deltas does not reuse earlier commentary', () => {
  expect(
    classifyTurn({
      aborted: false,
      frames: [
        text('Progress already delivered.'),
        frame({ type: 'text-start', messageId: 'empty-final', phase: 'final_answer' }),
        complete,
      ],
    }),
  ).toEqual({ kind: 'finished', text: '' })
})
