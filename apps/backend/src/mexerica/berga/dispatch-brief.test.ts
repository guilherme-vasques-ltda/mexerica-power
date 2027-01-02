import { expect, test } from 'bun:test'

import { config } from '@/config'

import { attemptBrief, resultText, retryBrief, stepBrief } from './dispatch-brief'
import { requestView } from './dispatch-store'

import type { BergaRequestDoc } from './dispatch-store'

const doc = {
  _id: 'request',
  title: 'Weekly report',
  status: 'done',
  steps: [{ botId: 'bot-gone', title: 'Draft', status: 'done', sessionId: 'task', prepared: true }],
} as unknown as BergaRequestDoc

test('a Bot that can no longer be named is reported as a Bot, never by its id', () => {
  const text = resultText(doc, new Map())

  expect(text).toContain('"bot":"Bot"')
  expect(text).not.toContain('bot-gone')
})

test('a Bot is reported by its name', () => {
  expect(resultText(doc, new Map([['bot-gone', 'Vendas']]))).toContain('"bot":"Vendas"')
})

test('the private Task uses the pinned Microsoft connection without exposing it in the request view', () => {
  const login = 'private@example.test'
  const connection = '0123456789abcdef01234567'
  const step = {
    ...doc.steps[0]!,
    status: 'waiting' as const,
    prompt: 'Read my inbox.',
    method: {
      packageId: 'inbox-kit',
      skill: 'read-inbox',
      accounts: [
        { provider: 'outlook', account: login },
        { provider: 'gmail', account: 'Store' },
      ],
    },
    methodPin: {
      accounts: [connection, 'gmail-id'],
      revision: 1,
      packageVersion: '1.0.0',
      skillVersion: '1.0.0',
    },
    methodWait: {
      receipt: 'receipt',
      problem: { kind: 'connection_missing' as const, missing: ['outlook'] },
    },
  }
  const request = { ...doc, steps: [step], createdAt: new Date(), updatedAt: new Date() }
  const briefs = [
    stepBrief({ title: 'Inbox' }, step, []),
    retryBrief(step, true),
    attemptBrief(step, { number: 2, max: 3, failed: [] }),
  ]

  for (const brief of briefs) {
    expect(brief).toContain(connection)
    expect(brief).toContain('"account":"Store"')
    expect(brief).not.toContain(login)
    expect(brief).not.toContain('gmail-id')
  }
  for (const audience of ['model', 'person'] as const) {
    const view = JSON.stringify(requestView(request, audience))

    expect(view).not.toContain(connection)
    expect(view).not.toContain(login)
  }
})

const outcomeStep = (
  title: string,
  kind: 'done' | 'blocked' | 'incomplete' | 'handoff_needed',
) => ({
  botId: 'bot-1',
  title,
  status: kind === 'done' ? 'done' : 'blocked',
  sessionId: `session-${title}`,
  prepared: true,
  summary: `${title} summary`,
  outcome: {
    kind,
    summary: `${title} summary`,
    evidence: 'EVIDENCE_SECRET',
    remaining: 'REMAINING_SECRET',
    reportId: `report-${title}`,
    at: new Date(),
  },
})

test('with the switch on, the briefs ask for an outcome and the notice stays short and ordered', () => {
  const switches = config.mexericaBergaOutcomes
  const bot = { title: 'Agenda', instructions: '' }

  try {
    config.mexericaBergaOutcomes = true
    const typed = stepBrief(bot, { title: 'x', prompt: 'y' }, [])

    expect(typed).toContain('data { outcome, evidence, remaining }')
    expect(typed).toContain('blocked')
    expect(typed).toContain('incomplete')
    expect(typed).toContain('handoff_needed')
    expect(retryBrief({ title: 'x' })).toContain('data { outcome, evidence, remaining }')
    expect(retryBrief({ title: 'x' })).toContain('If you cannot tell whether it happened')
    const long = `${'x'.repeat(300)} END`
    const ready = {
      botId: 'bot-1',
      title: 'ready',
      status: 'ready',
      sessionId: 'session-ready',
      prepared: true,
    }
    const request = {
      _id: 'request',
      title: 'Weekly report',
      status: 'failed',
      steps: [
        { ...outcomeStep('done-first', 'done'), summary: long },
        ready,
        { ...outcomeStep('blocked', 'blocked'), status: 'failed' },
        outcomeStep('incomplete', 'incomplete'),
        outcomeStep('handoff', 'handoff_needed'),
      ],
    } as unknown as BergaRequestDoc
    const text = resultText(request, new Map([['bot-1', 'Inbox']]))
    const notice = JSON.parse(text.slice(text.indexOf('\n{') + 1)) as {
      steps: { title: string; summary?: string; outcome?: string; session_id?: string }[]
    }

    expect(notice.steps.map((step) => step.title)).toEqual([
      'blocked',
      'incomplete',
      'handoff',
      'ready',
      'done-first',
    ])
    expect(notice.steps.at(-1)?.outcome).toBe('done')
    expect(notice.steps.at(-1)?.session_id).toBe('session-done-first')
    expect(notice.steps.at(-1)?.summary ?? '').toHaveLength(200)
    expect(notice.steps.at(-1)?.summary?.endsWith('…')).toBe(true)
    expect(text).not.toContain('EVIDENCE_SECRET')
    expect(text).not.toContain('REMAINING_SECRET')
    expect(text).toContain('Detalhes do desfecho')
    expect(text).toContain('Control tower')
    const late = resultText(request, new Map([['bot-1', 'Inbox']]), request.steps[0])

    expect(late).toContain('changed after its result was given')
    expect(late).toContain('Detalhes do desfecho')
    expect(late).not.toContain('EVIDENCE_SECRET')
  } finally {
    config.mexericaBergaOutcomes = switches
  }
})

test('with the switch off, the briefs and the notice behave as before', () => {
  const switches = config.mexericaBergaOutcomes
  const bot = { title: 'Agenda', instructions: '' }

  try {
    config.mexericaBergaOutcomes = false
    const typed = stepBrief(bot, { title: 'x', prompt: 'y' }, [])

    expect(typed).toContain('When you finish, call report_task once: done only after')
    expect(typed).not.toContain('data { outcome')
    expect(retryBrief({ title: 'x' })).not.toContain('data { outcome')
    const long = `${'x'.repeat(300)} END`
    const request = {
      _id: 'request',
      title: 'Weekly report',
      status: 'done',
      steps: [
        {
          botId: 'bot-1',
          title: 'Draft',
          status: 'done',
          sessionId: 'task',
          prepared: true,
          summary: long,
        },
      ],
    } as unknown as BergaRequestDoc
    const text = resultText(request, new Map([['bot-1', 'Inbox']]))

    expect(text).toContain(long)
    expect(text).toContain('what each step delivered')
    expect(text).not.toContain('Detalhes do desfecho')
    expect(text).not.toContain('outcome')
  } finally {
    config.mexericaBergaOutcomes = switches
  }
})

test('only a late step that is done may end without an answer', () => {
  const switches = config.mexericaBergaOutcomes
  const names = new Map([['bot-1', 'Agenda']])

  try {
    for (const on of [true, false]) {
      config.mexericaBergaOutcomes = on
      const done = outcomeStep('Book', 'done')
      const blocked = outcomeStep('Pay', 'blocked')
      const request = { ...doc, status: 'done' as const, steps: [done as never] }

      expect(resultText(request, names, done as never)).toContain('answer exactly (no response)')
      expect(resultText(request, names, blocked as never)).not.toContain('(no response)')
      expect(resultText(request, names)).not.toContain('(no response)')
    }
  } finally {
    config.mexericaBergaOutcomes = switches
  }
})
