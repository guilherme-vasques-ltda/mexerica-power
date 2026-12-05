import assert from 'node:assert/strict'
import { test } from 'node:test'

import { questionPart } from '../../components/agent/panel/openQuestionParts.ts'
import { requestQuestion } from '../../components/agent/panel/replyTarget.ts'

import { parseChatConnectCard } from './contract.ts'

const record = {
  id: 'req-1',
  category: 'preference',
  question: 'Connect Notion?',
  options: ['a', 'b'],
  mexericaConnect: { service: 'notion' },
}

test('a card rebuilt from the open request, as the Inbox shows it, is still a Mexerica Plugins card', () => {
  const question = requestQuestion(record)

  assert.deepEqual(question.mexericaConnect, { service: 'notion' })
  assert.deepEqual(parseChatConnectCard(questionPart(question).input), { service: 'notion' })
})

test('only a preference question carries the card', () => {
  assert.equal(requestQuestion({ ...record, category: 'integration' }).mexericaConnect, undefined)
  assert.equal(
    parseChatConnectCard(
      questionPart(requestQuestion({ ...record, mexericaConnect: undefined })).input,
    ),
    null,
  )
})
