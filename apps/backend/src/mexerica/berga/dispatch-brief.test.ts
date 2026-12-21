import { expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as agentCalendar from '@/mexerica/google-calendar/agent-auth'

import { resultText, retryBrief, stepBrief } from './dispatch-brief'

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

test('a step asked in a live call is told its one exception, only where the server lets a call act', () => {
  const switches = { ...config.mexericaVoice }
  const bot = { title: 'Agenda', instructions: '' }
  const step = { title: 'x', prompt: 'marque o dentista' }

  try {
    Object.assign(config.mexericaVoice, { berga: true, bergaActs: true })
    const typed = stepBrief(bot, step, [])
    const said = stepBrief(bot, step, [], true)

    expect(typed).not.toContain('calendar_create_event')
    expect(said).toContain('calendar_create_event once')
    expect(said).toContain('the server picks the owner’s own calendar')
    expect(said).toContain('never try again or another way')
    // Everything a typed request's step is told is still there.
    for (const part of typed.split('\n\n')) expect(said).toContain(part)
    Object.assign(config.mexericaVoice, { berga: true, bergaActs: false })
    expect(stepBrief(bot, step, [], true)).toBe(typed)
  } finally {
    Object.assign(config.mexericaVoice, switches)
  }
})

test('the opt-in calendar path keeps voice steps read-only with no alternate write', () => {
  const mode = spyOn(agentCalendar, 'agentCalendarEnabled').mockReturnValue(true)
  const switches = { ...config.mexericaVoice }
  const bot = { title: 'Agenda', instructions: '' }
  const step = { title: 'Calendar', prompt: 'Schedule a visit' }

  try {
    Object.assign(config.mexericaVoice, { berga: true, bergaActs: true })
    const spoken = stepBrief(bot, step, [], true)

    expect(spoken).toContain('only read and report')
    expect(spoken).toContain('do not attempt a write through another tool or connection')
    expect(spoken).not.toContain('calendar_create_event')
    expect(stepBrief(bot, step, [])).not.toContain('only read and report')
  } finally {
    mode.mockRestore()
    Object.assign(config.mexericaVoice, switches)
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
