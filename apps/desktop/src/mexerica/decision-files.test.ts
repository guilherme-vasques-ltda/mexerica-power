import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseChoiceRequest } from '../components/agent/panel/connectCardModel.ts'

import { DECISION_FILES_ENABLED } from './availability.ts'
import { transcriptChoice } from './decision-files.ts'

const call = {
  category: 'approval',
  question: 'Ship it?',
  body: 'The build is ready.',
  options: ['Yes', 'No'],
  files: ['group-1'],
}

test('a question card in the transcript draws no files while they are off', () => {
  assert.equal(DECISION_FILES_ENABLED, false)
  const card = transcriptChoice(parseChoiceRequest(call)!)

  assert.equal(card.question, 'Ship it?')
  assert.deepEqual(card.options, ['Yes', 'No'])
  assert.equal('files' in card, false)
})

test('once they are on, the transcript card keeps them', () => {
  assert.deepEqual(transcriptChoice(parseChoiceRequest(call)!, true).files, ['group-1'])
})
