import { afterEach, beforeEach, expect, test } from 'bun:test'
import { act } from 'react'

import {
  answer,
  body,
  click,
  dom,
  find,
  refusal,
  render,
  resetServer,
  server,
  text,
  unmount,
  written,
} from './testing/dom'

// Run with: cd apps/desktop && bun test src/mexerica/saved-answers/KeepAnswer.test.tsx

const { ChoiceCard } = await import('../../components/agent/panel/ChoiceCard')
const { DecisionAnswersContext } = await import('../../components/agent/panel/decisionAnswers')

const TICK = 'Use this answer next time'
const said = {
  question: 'What size do I ask for?',
  body: 'For the blue shirt.',
  answer: { choices: ['Show the chart'] },
}
const places = {
  agent: { canWrite: true, name: 'Nina', agentSessionId: 'nina' },
  project: { canWrite: true, name: 'Ipê Store', projectId: 'p1' },
  team: { canWrite: false },
}
const card = (over: { category?: string; answered?: string } = {}) =>
  render(
    <DecisionAnswersContext
      value={new Map([['call', { option: over.answered ?? 'Show the chart' }]])}
    >
      <ChoiceCard
        toolCallId="call"
        requestId="req"
        category={over.category ?? 'preference'}
        question="What size do I ask for?"
        body="For the blue shirt."
        options={['Ask the size', 'Show the chart']}
        state="closed"
      />
    </DecisionAnswersContext>,
  )

const holding = (scope: keyof typeof places) => ({
  ...places,
  [scope]: {
    ...places[scope],
    saved: { id: 'a1', version: 1, answer: { choices: ['Show the chart'] } },
  },
})

/** As the server does: what was kept shows in the next read of the question. */
const keeps = (scope: keyof typeof places) => () => {
  server.question = () => ({ canKeep: true, said, places: holding(scope) })

  return answer({ scope })
}

beforeEach(() => {
  resetServer()
  server.question = () => ({ canKeep: true, said, places })
  server.keep = keeps('agent')
})
afterEach(unmount)

test('an answer from the Inbox or a reload offers to keep it, and asks where', async () => {
  await card()
  expect(text()).toContain(TICK)
  expect(text()).not.toContain('Where it applies')
  await click(TICK)
  expect(text()).toContain('Where it applies')
  expect(text()).toContain('Only Nina, in all your conversations.')
  expect(text()).toContain('Agents in the Ipê Store project.')
  expect(text()).toContain('Only people who can change team instructions.')
  expect(find('Team').hasAttribute('data-disabled')).toBe(true)
  expect(text()).toContain('Those requests always come back to you.')
  expect(text()).not.toContain('What will be kept')
})

test('for a project it shows the exact words and who will read them', async () => {
  await card()
  await click(TICK)
  await click('This project')
  expect(text()).toContain('What will be kept')
  expect(text()).toContain('Question: What size do I ask for?')
  expect(text()).toContain('Details: For the blue shirt.')
  expect(text()).toContain('Answer: Show the chart')
  expect(text()).toContain('people with access to the Ipê Store project')
  await click('Keep answer')
  expect(written()).toEqual([
    ['keep', 't'.repeat(24), 'req', { scope: 'project', projectId: 'p1' }],
  ])
})

test('a place that does not exist is not drawn', async () => {
  server.question = () => ({ canKeep: true, said, places: { agent: places.agent } })
  await card()
  await click(TICK)
  expect(text()).not.toContain('This project')
  expect(text()).not.toContain('All Agents in the team.')
})

test('kept, then Undo deletes it and the box is offered again', async () => {
  await card()
  await click(TICK)
  await click('Keep answer')
  expect(text()).toContain('Answer kept. Where it applies: Nina')
  expect(document.activeElement?.textContent).toBe('Undo')
  await click('Undo')
  expect(written().at(-1)).toEqual(['remove', 't'.repeat(24), 'a1'])
  expect(text()).toContain(TICK)
  expect(document.activeElement?.getAttribute('role')).toBe('checkbox')
})

test('an answer deleted somewhere else since is not called kept', async () => {
  server.keep = () => answer()
  await card()
  await click(TICK)
  await click('Keep answer')
  expect(text()).toContain('This answer is no longer kept.')
})

test('a place that already answers is named, replaced, and Undo puts the old one back', async () => {
  const saved = { id: 'old', version: 3, answer: { choices: ['Ask the size'] } }

  server.question = () => ({ canKeep: true, said, places: { agent: { ...places.agent, saved } } })
  server.change = () => answer({ id: 'old', version: 4 })
  await card()
  await click(TICK)
  expect(text()).toContain('Already kept there: “Ask the size”. Saving replaces it.')
  await click('Replace answer')
  expect(written()).toEqual([
    ['change', 't'.repeat(24), 'old', { version: 3, answer: { choices: ['Show the chart'] } }],
  ])
  await click('Undo')
  expect(written().at(-1)).toEqual([
    'change',
    't'.repeat(24),
    'old',
    { version: 4, answer: { choices: ['Ask the size'] } },
  ])
})

test('the same answer already there cannot be kept twice', async () => {
  const saved = { id: 'old', version: 3, answer: { choices: ['Show the chart'] } }

  server.question = () => ({ canKeep: true, said, places: { agent: { ...places.agent, saved } } })
  await card()
  await click(TICK)
  expect(text()).toContain('This answer is already kept there.')
  expect((find('Keep answer') as HTMLButtonElement).disabled).toBe(true)
})

test('a failure keeps the choice and saving again works', async () => {
  let tries = 0

  server.keep = () => {
    if (tries++ === 0) throw refusal('internal')

    return keeps('project')()
  }
  await card()
  await click(TICK)
  await click('This project')
  await click('Keep answer')
  expect(body.querySelector('[role=alert]')?.textContent).toBe(
    'Could not keep it. Your answer was already sent to Nina. Try again.',
  )
  expect(find('This project').getAttribute('aria-checked')).toBe('true')
  await click('Keep answer')
  expect(text()).toContain('Answer kept. Where it applies: Project Ipê Store')
})

test('Esc closes the choices and gives focus back to the box', async () => {
  await card()
  await click(TICK)
  await act(async () => {
    find('Keep answer').dispatchEvent(
      new (dom.KeyboardEvent as unknown as typeof KeyboardEvent)('keydown', {
        key: 'Escape',
        bubbles: true,
      }),
    )
  })
  expect(text()).not.toContain('Where it applies')
  expect(document.activeElement?.getAttribute('role')).toBe('checkbox')
})

test('nothing is offered when it cannot be kept, on an older server or for an approval', async () => {
  server.question = () => ({ canKeep: false, places: {} })
  await card()
  expect(text()).not.toContain(TICK)
  await unmount()

  server.offered = () => false
  server.calls = []
  await card()
  expect(text()).not.toContain(TICK)
  expect(server.calls.map(([name]) => name)).toEqual(['offered'])
  await unmount()

  server.calls = []
  await card({ category: 'approval' })
  expect(server.calls).toEqual([])
})

test('a failed read of the question shows nothing', async () => {
  server.question = () => {
    throw refusal('internal')
  }
  await card()
  expect(text()).toContain('What size do I ask for?')
  expect(text()).not.toContain(TICK)
})
