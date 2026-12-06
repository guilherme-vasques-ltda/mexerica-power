import { expect, test } from 'bun:test'

import { compactTranscriptLine } from '@/lib/agent/db/transcript-read'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { persistedMessageToUiMessage } from '@/routes/mcp/transcript'
import { turnPrompt } from '@/routes/agent/chat-preview-prepare'
import {
  getFirstTranscriptMessage,
  normalizeTranscriptMessages,
  uiMessagesToTranscript,
} from '@/routes/agent/transcript'
import { turnInputMessages } from '@/routes/agent/turn-start-frame'

import type { UIMessage } from 'ai'

const visible = 'Connect my Huawei Cloud account to Mexerica.'
const instruction =
  'Use local_exec on device-1 at /usr/local/bin/hcloud for team-1, then call create_connector.'
const hidden = ['local_exec', 'device-1', '/usr/local/bin/hcloud', 'team-1', 'create_connector']
// What the Desktop sends for the cloud-account shortcut.
const wire = [
  {
    id: 'm1',
    role: 'user',
    parts: [
      { type: 'text', text: visible },
      { type: 'data-model-context', data: { text: instruction } },
    ],
  },
] as UIMessage[]

const textOf = (messages: { parts: unknown[] }[]) =>
  messages
    .flatMap((message) => message.parts)
    .filter((part) => (part as { type?: string }).type === 'text')
    .map((part) => (part as { text: string }).text)
    .join('\n')

test('no text part reaches a client: the turn-start frame and the stored transcript carry only the visible line as text', () => {
  const frame = turnInputMessages(uiMessagesToTranscript([...wire]))
  const stored = normalizeTranscriptMessages(frame)

  for (const messages of [frame, stored]) {
    expect(textOf(messages)).toBe(visible)
    for (const secret of hidden) expect(textOf(messages)).not.toContain(secret)
  }
  expect(getFirstTranscriptMessage(stored, 'fallback')).toBe(visible)
})

test('the model still receives the instruction, after the user words, in the turn prompt', () => {
  const { text } = turnPrompt({ resume: null, inputs: wire, carried: '' })

  expect(text.startsWith(visible)).toBe(true)
  for (const secret of hidden) expect(text).toContain(secret)
})

test('a fresh session keeps the instruction in its history preamble, and a transcript reader never sees it', () => {
  const messages = [
    wire[0],
    { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Checking your sign-in.' }] },
    { id: 'm3', role: 'user', parts: [{ type: 'text', text: 'Continue.' }] },
  ] as UIMessage[]
  const preamble = previewHistoryPreamble(messages) ?? ''
  const line = compactTranscriptLine({
    index: 0,
    role: 'user',
    parts: wire[0]!.parts,
    messageId: 'm1',
  })

  for (const secret of hidden) {
    expect(preamble).toContain(secret)
    expect(line).not.toContain(secret)
  }
  expect(line).toContain(visible)
})

test('a turn rebuilt from stored history (MCP, Slack, triggers) keeps the instruction for a new session', () => {
  const rebuilt = persistedMessageToUiMessage({
    messageId: 'm1',
    role: 'user',
    parts: wire[0]!.parts,
  })
  const preamble =
    previewHistoryPreamble([
      rebuilt,
      { id: 'm2', role: 'user', parts: [{ type: 'text', text: 'Continue.' }] },
    ] as UIMessage[]) ?? ''

  for (const secret of hidden) expect(preamble).toContain(secret)
})
