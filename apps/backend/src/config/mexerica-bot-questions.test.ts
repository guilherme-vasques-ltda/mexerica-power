import { afterEach, expect, test } from 'bun:test'

import { mexericaBotQuestionsConfig } from './mexerica-bot-questions'

const keys = ['MEXERICA_BOT_QUESTION_LIMITS', 'MEXERICA_BOT_QUESTIONS_PER_DAY']
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

test('question limits are on by default, with a limit per day', () => {
  for (const key of keys) delete process.env[key]

  expect(mexericaBotQuestionsConfig()).toEqual({ enabled: true, perDay: 200 })
})

test('the emergency switch and the limit are read from the server', () => {
  process.env.MEXERICA_BOT_QUESTION_LIMITS = 'false'
  process.env.MEXERICA_BOT_QUESTIONS_PER_DAY = '4'

  expect(mexericaBotQuestionsConfig()).toEqual({ enabled: false, perDay: 4 })
})
