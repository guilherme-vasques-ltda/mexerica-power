import { expect, test } from 'bun:test'

import { misfit } from './arguments'

const note = {
  name: 'personal_note_create',
  inputSchema: {
    type: 'object',
    properties: { body: { type: 'string' }, title: { type: 'string' } },
    required: ['body'],
  },
}

test('a guessed argument comes back with the schema, and nothing is dropped in silence', () => {
  const answer = misfit(note, { text: 'buy coffee' })

  expect(answer).toContain('Nothing ran')
  expect(answer).toContain('Missing: body.')
  expect(answer).toContain('Not taken: text.')
  expect(answer).toContain(JSON.stringify(note.inputSchema))
  expect(misfit(note, { body: 'buy coffee', date: 'tomorrow' })).toContain('Not taken: date.')
})

test('arguments that fit run, with or without a label', () => {
  expect(misfit(note, { body: 'buy coffee' })).toBeUndefined()
  expect(misfit(note, { body: 'buy coffee', label: 'Save the note' })).toBeUndefined()
})

test('a tool that does not list its arguments, or takes any, is left to answer by itself', () => {
  expect(misfit({ name: 'probe' }, { any: 1 })).toBeUndefined()
  const open = { ...note.inputSchema, additionalProperties: true }

  expect(misfit({ name: 'open', inputSchema: open }, { body: 'x', any: 1 })).toBeUndefined()
})
