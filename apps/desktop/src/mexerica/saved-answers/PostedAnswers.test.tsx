import { afterEach, beforeEach, expect, test } from 'bun:test'

import { answer, click, render, resetServer, server, text, unmount, written } from './testing/dom'

// Run with: cd apps/desktop && bun test src/mexerica/saved-answers/PostedAnswers.test.tsx

const { ChannelMessage } = await import('../../components/channels/ChannelPost')

const team = 't'.repeat(24)
const said = { question: 'Which size?', answer: { choices: ['Ask'] } }
const post = (metadata: object, sentAt = new Date()) =>
  render(
    <ChannelMessage
      message={
        {
          id: 'post',
          role: 'user',
          parts: [{ type: 'text', text: 'Ask' }],
          metadata: { version: 1, sentAt: sentAt.toISOString(), ...metadata },
        } as never
      }
      at={sentAt.getTime()}
      first
      fresh={false}
      viewerId="me"
      teamId={team}
      links={{ channelId: 'chat', renderLink: (_href, children) => children }}
      onOpenBot={() => {}}
    />,
  )
const reply = (id: string) => ({
  source: 'nuphos',
  sender: { type: 'user', id, displayName: 'Ana' },
  requestId: 'req',
})

beforeEach(() => {
  resetServer()
  server.question = () => ({ canKeep: true, said, places: { team: { canWrite: true } } })
})
afterEach(unmount)

test("the person's own recent reply to a card can be kept in the Agent's chat", async () => {
  await post(reply('me'))
  await click('Use this answer next time')
  expect(text()).toContain('Question: Which size?')
  await click('Keep answer')
  expect(written()).toEqual([['keep', team, 'req', { scope: 'team' }]])
})

test("an old reply, or someone else's, asks the server nothing", async () => {
  await post(reply('me'), new Date('2026-01-01'))
  await unmount()
  await post(reply('other'))
  expect(text()).not.toContain('Use this answer next time')
  expect(server.calls.filter(([name]) => name === 'question')).toEqual([])
})

test("an Agent's post says which kept answer its turn used; a person's never does", async () => {
  const { canManage: _manage, ...used } = answer()
  const usedAnswers = [used]

  await post({
    source: 'agent.thread',
    sourceSessionId: 'nina',
    sender: { type: 'agent', id: 'nina', displayName: 'Nina' },
    usedAnswers,
  })
  expect(text()).toContain('I used a saved answer: Show the chart')
  await unmount()
  await post({ ...reply('me'), usedAnswers })
  expect(text()).not.toContain('I used a saved answer')
})
