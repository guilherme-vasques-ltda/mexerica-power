import { expect, test } from 'bun:test'

import { buildTurnRulesMessage } from './chat-system-messages'

test("todos are the agent's notebook, with no rule for what counts as a request", () => {
  const rules = buildTurnRulesMessage()

  expect(rules).toContain('cross off a note you no longer need to remember.')
  expect(rules).not.toContain('add every piece of work a person asks of you')
  expect(rules).not.toContain('trigger fires, agent or system messages and standing preferences')
  expect(rules).not.toContain('make sure it is in todos.')
  expect(rules).not.toContain('tidy it as a turn ends')
})

test('turn rules cover mid-turn steering, compaction, block transparency, and skill selection', () => {
  const rules = buildTurnRulesMessage()

  expect(rules).toContain('## Mid-turn steering and context compaction')
  expect(rules).toContain('steers the ongoing task by default')
  expect(rules).toContain('Context compaction does not end or restart the task')
  expect(rules).toContain('## Transparency on confirmations and blocks')
  expect(rules).toContain('## Skill selection')
})
