// Enter the routes/agent module graph through its barrel first, so the
// constants ↔ run-pump-helpers cycle initializes in production order.
import '@/routes/agent'

import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { compactTranscriptLine } from '@/lib/agent/db/transcript-read'
import { systemSender } from '@/lib/agent/message-metadata'
import { renderInjectedUserMessages } from '@/lib/agent/pending-message-render'
import { steeringHistoryText } from '@/lib/agent/steering-history'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { lastUserMessageText, turnPrompt } from '@/routes/agent/chat-preview-prepare'

import { bergaContinuity } from './berga/history'
import { renderStoredMessage, storedMessageBody } from './stored-message-text'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

const flags = [config.mexericaTriggerEventValues, config.mexericaOutsideContentNotes] as const

afterEach(() => {
  ;[config.mexericaTriggerEventValues, config.mexericaOutsideContentNotes] = flags
})

type Kind = 'trigger' | 'meeting'
const TAG: Record<Kind, string> = { trigger: 'event-value', meeting: 'meeting-content' }
const fenced = (kind: Kind, value: string) => `<${TAG[kind]}>\n${value}\n</${TAG[kind]}>`
const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u
const owner = {
  version: 1,
  sender: { type: 'user', id: 'owner', displayName: 'Owner' },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
}
const asMessage = (id: string, text: string, metadata: unknown) =>
  ({ id, role: 'user', parts: [{ type: 'text', text }], metadata }) as UIMessage
const filler = (id: string) =>
  ({ id, role: 'assistant', parts: [{ type: 'text', text: 'z'.repeat(9_000) }] }) as UIMessage

/** A stored meeting or Trigger message: `before` and `after` are the server's or owner's words. */
function stored(kind: Kind, before: string, value: string, after = '') {
  const sender =
    kind === 'trigger'
      ? systemSender('trigger:t1', 'Deploy alert', '/teams/t/triggers/t1')
      : systemSender('meeting:bot-1', 'Meeting')
  const text = before + value + after

  return {
    text,
    metadata: { ...sender, outsideSpans: [[before.length, before.length + value.length]] },
  }
}

/** Every path that hands a stored message's text to the model, and whether it trims it. */
const paths: Record<
  string,
  { trims: boolean; render: (text: string, metadata: unknown) => string }
> = {
  'turn text': {
    trims: false,
    render: (text, metadata) =>
      turnPrompt({ resume: null, inputs: [asMessage('m1', text, metadata)], carried: '' }).text,
  },
  'turn lead': {
    trims: false,
    render: (text, metadata) =>
      turnPrompt({
        resume: null,
        inputs: [asMessage('m1', text, metadata), asMessage('o1', 'ok', owner)],
        carried: '',
      }).lead(),
  },
  'last message': {
    trims: false,
    render: (text, metadata) => lastUserMessageText([asMessage('m1', text, metadata)]),
  },
  queue: {
    trims: true,
    render: (text, metadata) =>
      renderInjectedUserMessages([{ id: 'm1', renderedText: text, metadata }] as never),
  },
  history: {
    trims: false,
    render: (text, metadata) =>
      previewHistoryPreamble([asMessage('m1', text, metadata), asMessage('o1', 'ok', owner)]) ?? '',
  },
  steering: {
    trims: false,
    render: (text, metadata) => steeringHistoryText({ id: 'm1', text, metadata }) ?? '',
  },
  read_conversation: {
    trims: true,
    render: (text, metadata) =>
      compactTranscriptLine({
        index: 0,
        role: 'user',
        parts: [{ type: 'text', text }],
        metadata,
      } as never),
  },
  'MCP queue': { trims: false, render: (text, metadata) => storedMessageBody(text, metadata) },
}

const on = () => {
  config.mexericaTriggerEventValues = true
  config.mexericaOutsideContentNotes = true
}

for (const kind of ['trigger', 'meeting'] as const)
  for (const [name, path] of Object.entries(paths)) {
    test(`${name}, ${kind}: a value at the start with blank space stays fenced`, () => {
      on()
      const { text, metadata } = stored(kind, '', '   x y', '\nthen deploy')
      const body = path.render(text, metadata)

      expect(body).toContain(fenced(kind, path.trims ? 'x y' : '   x y'))
      expect(body.split(fenced(kind, path.trims ? 'x y' : '   x y'))[0]).not.toContain('x y')
    })

    test(`${name}, ${kind}: a value with a surrogate pair at its edges stays whole and fenced`, () => {
      on()
      const { text, metadata } = stored(kind, 'Said: ', '😀 ok 😀', ' end')
      const body = path.render(text, metadata)

      expect(body).toContain(fenced(kind, '😀 ok 😀'))
      expect(body).not.toMatch(lone)
    })
  }

test('read_conversation trims, then cuts the end: the cut value stays fenced, the marker outside', () => {
  on()
  for (const kind of ['trigger', 'meeting'] as const) {
    const { text, metadata } = stored(kind, '  Log: ', 'y'.repeat(5_000))
    const line = paths.read_conversation!.render(text, metadata)

    expect(line).toContain(`Log: \n<${TAG[kind]}>\n${'y'.repeat(3_995)}\n</${TAG[kind]}>`)
    expect(line).toEndWith('\n… [truncated]')
  }
})

test('a cut that would split a character keeps it out whole', () => {
  on()
  const { text, metadata } = stored('trigger', 'A: ', `${'x'.repeat(3_996)}😀zzz`)
  const line = paths.read_conversation!.render(text, metadata)
  const start = renderStoredMessage('m1', text, metadata, { start: { drop: 4_000, marker: '…' } })

  expect(line).not.toMatch(lone)
  expect(line).toContain(`${'x'.repeat(10)}\n</event-value>`)
  expect(start).not.toMatch(lone)
  expect(start).toContain(`…\n${fenced('trigger', 'zzz')}`)
})

test('history cut from its start keeps a value that crossed the cut fenced', () => {
  on()
  for (const kind of ['trigger', 'meeting'] as const) {
    const { text, metadata } = stored(kind, 'Owner words ', 'v'.repeat(40_000), ' tail')
    const history = paths.history!.render(text, metadata)

    expect(history).toContain(`User: `)
    expect(history).toMatch(new RegExp(`…\\n<${TAG[kind]}>\\nv+\\n</${TAG[kind]}>`, 'u'))
    expect(history).not.toContain('Owner words')
  }
})

test('with the settings off, every path shows the stored text as it did', () => {
  config.mexericaTriggerEventValues = false
  config.mexericaOutsideContentNotes = false
  for (const kind of ['trigger', 'meeting'] as const)
    for (const path of Object.values(paths)) {
      const { text, metadata } = stored(kind, 'Alert ', 'firing')

      expect(path.render(text, metadata)).toContain('Alert firing')
      expect(path.render(text, metadata)).not.toContain(`<${TAG[kind]}>`)
    }
})

test("BERGA continuity does not list a meeting or Trigger message as the person's words", () => {
  on()
  const conversation = {
    sessionId: 'berga-chat',
    userId: 'owner',
    teamId: 'team-a',
    title: 'BERGA',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    metadata: { source: 'agent.berga' },
  } as AgentConversation
  const trigger = stored('trigger', 'Deploy ', 'main')
  const meeting = stored('meeting', 'Meeting ended. ', 'Ana: do it')
  const prior = [
    asMessage('m1', 'Plan the release.', owner),
    asMessage('t1', trigger.text, trigger.metadata),
    asMessage('t2', meeting.text, meeting.metadata),
    asMessage('m2', 'Use the short form.', owner),
    ...['a', 'b', 'c', 'd'].map(filler),
  ]
  const continuity = bergaContinuity({ conversation, teamId: 'team-a', prior }) ?? ''

  expect(continuity).toContain('Plan the release.')
  expect(continuity).toContain('Use the short form.')
  expect(continuity).not.toContain('main')
  expect(continuity).not.toContain('Ana: do it')
})

test('read_conversation still trims each part of a message with no marked ranges', () => {
  const line = compactTranscriptLine({
    index: 3,
    role: 'assistant',
    parts: [
      { type: 'text', text: '  first  ' },
      { type: 'text', text: '\nsecond\n' },
    ],
  } as never)

  expect(line).toBe('#3 assistant: first\nsecond')
})
