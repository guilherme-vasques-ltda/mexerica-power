import { afterEach, beforeEach, expect, mock, test } from 'bun:test'

import { body, click, render, resetServer, text, unmount } from '../saved-answers/testing/dom'

// Run with: cd apps/desktop && bun test src/mexerica/activity-detail/RefusedChannelLine.test.tsx

const edited: unknown[][] = []

mock.module('../bot-settings/openBotEditor', () => ({
  openBotEditor: (...args: unknown[]) => edited.push(args.slice(0, 2)),
}))

const { ToolPartView } = await import('../../components/agent/panel/ToolPartView')
const { CardConversationContext } = await import('../../components/agent/panel/connectCardContext')
const { rememberOpenedConversation } = await import('../../lib/openedConversation')

const SAID = 'The Agent could not post in another channel.'
const step = (isOwner: boolean, needsFullAccess?: true) => {
  rememberOpenedConversation({ sessionId: 'bot-1', avatar: 'leaf', isOwner, messages: [] } as never)

  return render(
    <CardConversationContext value={{ sessionId: 'bot-1', teamId: 't1' } as never}>
      <ToolPartView
        now={0}
        part={{
          type: 'tool',
          toolCallId: 'refused',
          toolName: 'channel_post',
          input: {},
          state: 'output-error',
          errorText: SAID,
          needsFullAccess,
        }}
      />
    </CardConversationContext>,
  )
}
const button = () =>
  [...body.querySelectorAll<HTMLElement>('button')].find(
    (each) => each.textContent === 'Change access',
  )

beforeEach(() => {
  resetServer()
  edited.length = 0
})
afterEach(unmount)

test('the owner reads what was refused without opening it, and goes to its access', async () => {
  await step(true, true)
  expect(text()).toContain(SAID)
  await click(button()!)
  expect(edited).toEqual([['bot-1', 'connections']])
})

test('anyone else reads it with no button', async () => {
  await step(false, true)
  expect(text()).toContain(SAID)
  expect(button()).toBeUndefined()
})

test('any other failed step stays folded', async () => {
  await step(true)
  expect(text()).not.toContain(SAID)
})

test('a command stays in view with the reason', async () => {
  await render(
    <ToolPartView
      now={0}
      part={{
        type: 'tool',
        toolCallId: 'refused',
        // Pi names a call by what it says it does.
        toolName: 'Build the report',
        input: { command: 'make report' },
        state: 'output-error',
        errorText: 'The Agent could not run a command.',
        needsFullAccess: true,
      }}
    />,
  )
  expect(text()).toContain('The Agent could not run a command.')
  expect(text()).toContain('make report')
})
