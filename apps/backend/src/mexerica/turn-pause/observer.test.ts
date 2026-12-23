import { expect, test } from 'bun:test'

import { TURN_PAUSE_LIMITS } from '@/config/mexerica-turn-pause'

import { createPauseObserver, safeToolName } from './observer'

import type { PausedToolUpdate } from './observer'

const SECRET = ['sk', 'live', 'FICTICIO', '1234567890abcdefghij'].join('-')
let n = 0

const finish = (
  tool: string,
  input: unknown,
  status = 'completed',
  extra: Partial<PausedToolUpdate> = {},
): PausedToolUpdate[] => {
  const toolCallId = `call-${++n}`

  return [
    {
      toolCallId,
      title: `Run ${tool}`,
      rawInput: input,
      status: 'in_progress',
      acpCall: { tool },
      ...extra,
    },
    { toolCallId, title: `Run ${tool}`, status, acpCall: { tool }, ...extra },
  ]
}

function feed(updates: PausedToolUpdate[]) {
  const observer = createPauseObserver(TURN_PAUSE_LIMITS)
  const verdicts = updates.map((update) => observer.observe(update)).filter(Boolean)

  return { observer, verdicts }
}

test('the same call twelve times pauses; eleven do not', () => {
  const calls = (times: number) =>
    Array.from({ length: times }, () => finish('Read', { path: '/a.txt' })).flat()

  expect(feed(calls(11)).verdicts).toEqual([])
  const { verdicts } = feed(calls(12))

  expect(verdicts).toEqual([{ code: 'repeat', count: 12, tool: 'Read' }])
})

test('a short cycle repeated six times pauses', () => {
  const round = () => [
    ...finish('Read', { path: '/a' }),
    ...finish('Edit', { path: '/a', text: 'x' }),
    ...finish('Bash', { command: 'test' }, 'failed'),
  ]
  const five = feed(Array.from({ length: 5 }, round).flat())

  expect(five.verdicts).toEqual([])
  const six = feed(Array.from({ length: 6 }, round).flat())

  expect(six.verdicts.map((v) => v?.code)).toEqual(['cycle'])
  expect(six.verdicts[0]?.count).toBe(6)
})

test('eight tool errors in a row pause, and a success in between starts the count again', () => {
  const failing = (times: number) =>
    Array.from({ length: times }, (_, i) =>
      finish('Bash', { command: `try ${String(i)}` }, 'failed'),
    ).flat()

  expect(feed(failing(7)).verdicts).toEqual([])
  expect(feed(failing(8)).verdicts).toEqual([{ code: 'error', count: 8, tool: 'Bash' }])
  const broken = [...failing(5), ...finish('Read', { path: '/ok' }), ...failing(5)]

  expect(feed(broken).verdicts).toEqual([])
})

test('an MCP tool that answers isError counts as an error step', () => {
  const steps = Array.from({ length: 8 }, (_, i) =>
    finish(`mcp__crm__lookup`, { id: i }, 'completed', {
      rawOutput: { isError: true, content: [{ text: SECRET }] },
    }),
  ).flat()

  expect(feed(steps).verdicts.map((v) => v?.code)).toEqual(['error'])
})

test('tools that run in parallel never count', () => {
  const batch = (i: number) => {
    const ids = [`p${String(i)}a`, `p${String(i)}b`]
    const starts = ids.map((toolCallId): PausedToolUpdate => ({
      toolCallId,
      title: 'Read',
      rawInput: { path: '/same' },
      status: 'in_progress',
      acpCall: { tool: 'Read' },
    }))
    const ends = ids.map((toolCallId): PausedToolUpdate => ({
      toolCallId,
      title: 'Read',
      status: 'failed',
      acpCall: { tool: 'Read' },
    }))

    return [...starts, ...ends]
  }
  const { verdicts, observer } = feed(Array.from({ length: 20 }, (_, i) => batch(i)).flat())

  expect(verdicts).toEqual([])
  expect(observer.summary().steps).toBe(0)
})

test('a call that never ran or was cancelled says nothing about looping', () => {
  const steps = Array.from({ length: 20 }, () => finish('Read', { path: '/x' }, 'cancelled')).flat()

  expect(feed(steps).verdicts).toEqual([])
})

test('the summary keeps tool names and counts, and nothing the tools were given or answered', () => {
  const steps = Array.from({ length: 12 }, () =>
    finish('mcp__vault__read', { token: SECRET }, 'failed', {
      rawOutput: { error: `bad ${SECRET}` },
    }),
  ).flat()
  const { observer, verdicts } = feed(steps)
  const text = JSON.stringify({ verdicts, summary: observer.summary() })

  expect(text).not.toContain('FICTICIO')
  expect(text).not.toContain(SECRET)
  expect(observer.summary()).toEqual({
    steps: 12,
    failed: 12,
    tools: [{ name: 'mcp__vault__read', count: 12 }],
  })
})

test('a tool name that is not an identifier, or looks like a token, is not shown', () => {
  expect(safeToolName('mcp__crm__lookup')).toBe('mcp__crm__lookup')
  expect(safeToolName('Run `cat /etc/hosts`')).toBeNull()
  expect(safeToolName(SECRET)).toBeNull()
  expect(safeToolName('A'.repeat(40))).toBeNull()
  expect(safeToolName(undefined)).toBeNull()
})
