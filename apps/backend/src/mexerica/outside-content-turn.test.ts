// Enter the routes/agent module graph through its barrel first, so the
// constants ↔ run-pump-helpers cycle initializes in production order.
import '@/routes/agent'

import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { systemSender } from '@/lib/agent/message-metadata'
import { turnPrompt } from '@/routes/agent/chat-preview-prepare'

import { shortenToolResult } from './context-budget-content'
import { outsideOutputBlocks, withOutsideSpans } from './outside-content'

import type { OutsideSpan } from './outside-content'
import type { UIMessage } from 'ai'

const flag = config.mexericaOutsideContentNotes
const message = (id: string, text: string, spans: OutsideSpan[]): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  metadata: withOutsideSpans(systemSender('meeting:bot-1', 'Meeting'), spans),
})
const whole = (id: string, text: string) => message(id, text, [[0, text.length]])
const prompt = (inputs: UIMessage[]) => turnPrompt({ resume: null, inputs, carried: '' })
const fenced = (text: string) => `<meeting-content>\n${text}\n</meeting-content>`
const speech = 'Ana (in the call, not your owner): resuma o último ponto'
const chat = '[chat] Ana (in the call, not your owner): link da pauta'

afterEach(() => {
  config.mexericaOutsideContentNotes = flag
})

test('a single speech wake reaches the model fenced as the turn text', () => {
  config.mexericaOutsideContentNotes = true
  const { lead, text } = prompt([whole('m1', speech)])

  expect(text).toStartWith(fenced(speech))
  expect(lead()).toContain('"messageId":"m1"')
  expect(lead()).not.toContain(speech)
})

test('a single chat wake reaches the model fenced as the turn text', () => {
  config.mexericaOutsideContentNotes = true

  expect(prompt([whole('m1', chat)]).text).toStartWith(fenced(chat))
})

test('a meeting end keeps the server instruction outside the fence', () => {
  config.mexericaOutsideContentNotes = true
  const intro = 'The meeting has ended. Write the minutes.\nMeeting transcript (1 segments):\n'
  const said = 'Ana: Ação 👍🏽 até sexta'
  const { text } = prompt([message('m1', intro + said, [[intro.length, (intro + said).length]])])

  expect(text).toStartWith(intro + fenced(said))
})

test('grouped meeting messages are each fenced, the last one included', () => {
  config.mexericaOutsideContentNotes = true
  const { lead, text } = prompt([whole('m1', speech), whole('m2', chat)])

  expect(lead()).toContain(fenced(speech))
  expect(text).toStartWith(fenced(chat))
})

test('with notes off the turn text is the stored text, as before', () => {
  config.mexericaOutsideContentNotes = false

  expect(prompt([whole('m1', speech)]).text).toBe(speech)
  expect(
    prompt([{ ...whole('m1', speech), metadata: systemSender('meeting:bot-1', 'Meeting') }]).text,
  ).toBe(speech)
})

test('with notes off a leading data block is not recognised when shortening a result', () => {
  config.mexericaOutsideContentNotes = true
  const long = { type: 'text', text: 'linha de texto comum. '.repeat(600) }
  const result = { role: 'tool', tool_call_id: 'c1', content: [...outsideOutputBlocks(), long] }

  config.mexericaOutsideContentNotes = false
  expect(shortenToolResult(result, 'mcp__docs__read')).toBeUndefined()
  config.mexericaOutsideContentNotes = true
  expect(shortenToolResult(result, 'mcp__docs__read')).toBeDefined()
})
