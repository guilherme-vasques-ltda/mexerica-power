import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  answer,
  body,
  click,
  find,
  render,
  resetServer,
  server,
  text,
  unmount,
  written,
} from './testing/dom'

// Run with: cd apps/desktop && bun test src/mexerica/saved-answers/SavedAnswerLine.test.tsx

const { ToolPartView } = await import('../../components/agent/panel/ToolPartView')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')
const { rememberOpenedConversation } = await import('../../lib/openedConversation')
const { queryClient } = await import('../../lib/query/client')
const { teamMembersQuery } = await import('../../lib/query/team')

const { canManage: _manage, ...savedAnswer } = answer()
const payload = { status: 'used_saved_answer', savedAnswer, instruction: 'Tell the person.' }
let sent: unknown[][] = []

const step = (output: unknown) =>
  render(
    <ConnectCardContext value={{ send: (...args) => void sent.push(args) }}>
      <ToolPartView
        now={0}
        part={{
          type: 'tool',
          toolCallId: 'used',
          toolName: 'use_saved_answer',
          input: { id: 'a1' },
          state: 'output-available',
          output,
        }}
      />
    </ConnectCardContext>,
  )
const open = () => click(body.querySelector<HTMLElement>('button[aria-expanded]')!)

beforeEach(() => {
  resetServer()
  sent = []
})
afterEach(unmount)

test.each([
  ['the object', payload],
  ['content blocks', [{ type: 'text', text: JSON.stringify(payload) }]],
])('%s reads as the line, and opens to who kept it and where', async (_shape, output) => {
  await step(output)
  expect(text()).toContain('I used a saved answer: Show the chart')
  expect(text()).not.toContain('Question:')
  await open()
  expect(text()).toContain('Question: What size do I ask for?')
  expect(text()).toContain('Kept by you on')
  expect(text()).toContain('Where it applies: Nina')
  find('Ask me this time')
  find('Change answer')
})

test("a colleague's name comes from the team, as the stored copy has none", async () => {
  const stored = { ...payload, savedAnswer: { ...savedAnswer, keptBy: { userId: 'bia' } } }
  const members = [{ id: 'bia', name: 'Bia' }] as never

  queryClient.setQueryData(teamMembersQuery('t'.repeat(24)).queryKey, members)
  await step(stored)
  await open()
  expect(text()).toContain('Kept by Bia on')
})

test('an unexpected shape stays a plain tool row', async () => {
  await step({ status: 'used_saved_answer', savedAnswer: { id: 'a1' } })
  expect(text()).not.toContain('I used a saved answer')
})

test('asking this time sends one plain visible message, once', async () => {
  await step(payload)
  await open()
  await click('Ask me this time')
  expect(sent).toEqual([
    ['Ask me this time instead of using the saved answer: “What size do I ask for?”'],
  ])
  expect((find('Ask me this time') as HTMLButtonElement).disabled).toBe(true)
})

test('changing an answer deleted since says so', async () => {
  server.list = () => ({ items: [], paused: false })
  await step(payload)
  await open()
  await click('Change answer')
  expect(text()).toContain('This answer was deleted. The Agent will ask again.')
})

test('someone who cannot change it is told it is read only', async () => {
  server.list = () => ({ items: [answer({ canManage: false })], paused: false })
  await step(payload)
  await open()
  await click('Change answer')
  expect(text()).toContain('Read only')
})

test('changing it opens the dialog with the current answer', async () => {
  await step(payload)
  await open()
  await click('Change answer')
  expect(body.querySelector('[role=dialog]')?.textContent).toContain('Change answer')
  expect(find('Show the chart').getAttribute('aria-checked')).toBe('true')
})

test('from a conversation it can move to that Agent or its project', async () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = {
    id,
    name: 'Ipê Store',
    folder: 'Mexerica/ipe-store',
    repos: [],
    revision: 1,
    canEdit: true,
  }

  server.projects = (_team, op) => ({
    ok: true,
    value:
      (op as { kind: string }).kind === 'capabilities' ? { projects: 1 } : { projects: [project] },
  })
  server.list = () => ({ items: [answer({ scope: 'team', agentName: undefined })], paused: false })
  rememberOpenedConversation({
    sessionId: 'chat',
    title: 'Nina',
    avatar: '01',
    mexericaProjectId: id,
  } as never)
  await step({ ...payload, savedAnswer: { ...savedAnswer, scope: 'team' } })
  await open()
  await click('Change answer')
  find('This Agent')
  await click('This project')
  await click('Save answer')
  expect(written()[0]!.at(-1)).toEqual({ version: 1, where: { scope: 'project', projectId: id } })
})

test('an older server keeps the record and offers no action', async () => {
  server.offered = () => false
  await step(payload)
  await open()
  expect(text()).toContain('Question: What size do I ask for?')
  expect(text()).not.toContain('Ask me this time')
  expect(text()).not.toContain('Change answer')
})
