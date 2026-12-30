import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { atlasError } from '../../api/errors'
import { AuthorizationApprovalActions } from '../../components/agent/panel/AuthorizationActions'
import { AuthorizationActionContext } from '../../components/agent/panel/parts'
import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { BotChatToolApproval } from '../../components/channels/BotChatToolApproval'
import { CurrentUserContext } from '../../hooks/useCurrentUser'
import { ToolApprovalCard } from '../../views/inbox/ToolApprovalCard'

import type {
  ApprovalSourceMessage,
  ApprovalSourceRequest,
} from '../../../shared/mexerica/approval-source'
import type { AgentConversation } from '../../api/agent-types'
import type { UserInfo } from '../../types'

const TEXT = 'Quoted budget <script>unsafe</script> https://example.test'
const address = { teamId: 'team', sessionId: 'bot', waitId: 'wait', toolCallId: 'call' }
const source: ApprovalSourceMessage = { channelId: 'channel', messageId: 'post', text: TEXT }
const approval = {
  ...address,
  title: 'Send reply',
  description: '',
  input: { text: 'Ready' },
  at: 1,
}

async function setup(surface: 'panel' | 'chat' | 'inbox') {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const reads: ApprovalSourceRequest[] = []
  const sent: unknown[] = []
  const links: string[] = []
  let answer = () => Promise.resolve(source)

  Object.assign(dom, {
    api: {
      agentReadApprovalSource: (request: ApprovalSourceRequest) => {
        reads.push(request)

        return answer()
      },
      agentDecideToolApproval: (...args: unknown[]) => {
        sent.push(args)

        return Promise.resolve({ ok: true })
      },
    },
  })
  const { createRoot } = await import('react-dom/client')
  const box = dom.document.createElement('div')

  dom.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const render = (offered = true, request = address, userId = 'owner') => {
    const { teamId, sessionId, waitId, toolCallId } = request
    const chat = {
      ...approval,
      toolCallId,
      waitId,
      ...(offered && { hasSource: true as const }),
    }
    const card =
      surface === 'panel' ? (
        <AuthorizationActionContext.Provider
          value={{
            activeToolCallId: toolCallId,
            readOnly: false,
            decide: (...args) => void sent.push(args),
          }}
        >
          <AuthorizationApprovalActions
            toolCallId={toolCallId}
            source={offered ? request : undefined}
          >
            Send reply
          </AuthorizationApprovalActions>
        </AuthorizationActionContext.Provider>
      ) : surface === 'chat' ? (
        <BotChatToolApproval teamId={teamId} botId={sessionId} approval={chat} />
      ) : (
        <ToolApprovalCard
          teamId={teamId}
          row={{
            conversation: { sessionId, title: 'Shop Agent' } as AgentConversation,
            bot: undefined,
            request: {
              id: `tool-approval:${waitId}`,
              category: 'tool-approval',
              question: 'Send reply',
              approvalTitle: 'Send reply',
              input: approval.input,
              toolCallId,
              approvalWaitId: waitId,
              approvalHasSource: offered,
              askedAt: '2026-12-22T09:00:00Z',
              status: 'open',
            },
          }}
          onOpenSource={() => {}}
        />
      )

    return act(() =>
      root.render(
        <CurrentUserContext.Provider value={{ id: userId } as UserInfo}>
          <QueryClientProvider client={client}>
            <ChatLinkMenuContext.Provider
              value={{
                open: (href) => Boolean(links.push(href)),
                openExternal: () => {},
                openInApp: () => {},
                copyLink: () => {},
              }}
            >
              {card}
            </ChatLinkMenuContext.Provider>
          </QueryClientProvider>
        </CurrentUserContext.Provider>,
      ),
    )
  }
  const button = (name: string) =>
    [...box.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === name)
  const click = (name: string) =>
    act(async () => {
      const target = button(name)

      assert.ok(target, name)
      target.click()
      await new Promise((resolve) => setTimeout(resolve, 15))
    })

  return {
    render,
    reads,
    sent,
    links,
    box,
    button,
    click,
    answerWith: (give: typeof answer) => {
      answer = give
    },
    close: () => act(() => root.unmount()),
  }
}

for (const surface of ['panel', 'chat', 'inbox'] as const) {
  test(`${surface}: opens and closes an authorized quote without answering the approval`, async () => {
    const ui = await setup(surface)

    await ui.render(false)
    assert.equal(ui.button('Show source'), undefined)
    await ui.render()
    assert.deepEqual(ui.reads, [])
    await ui.click('Show source')
    assert.deepEqual(ui.reads, [address])
    assert.equal(ui.box.querySelector('blockquote')?.textContent, TEXT)
    assert.equal(ui.box.querySelector('script'), null)
    assert.equal(ui.box.querySelector('blockquote a'), null)
    assert.ok(ui.button('Approve once'))
    await ui.click('Open original message')
    assert.deepEqual(ui.reads, [address, address])
    assert.deepEqual(ui.links, ['/teams/team/agent/channel'])
    await ui.click('Hide source')
    assert.equal(ui.box.querySelector('blockquote'), null)
    assert.deepEqual(ui.sent, [])
    await ui.close()
  })
}

test('discards an outstanding read after the account or pending action changes', async () => {
  const ui = await setup('inbox')
  const pending = Promise.withResolvers<ApprovalSourceMessage>()

  await ui.render()
  ui.answerWith(() => pending.promise)
  await ui.click('Show source')
  await ui.render(true, { ...address, waitId: 'later' }, 'another-person')
  await act(async () => {
    pending.resolve(source)
  })
  assert.equal(ui.box.querySelector('blockquote'), null)
  assert.equal(ui.box.textContent?.includes(TEXT), false)
  assert.deepEqual(ui.sent, [])
  await ui.close()
})

test('revocation before opening the original hides the quote and leaves approval open', async () => {
  const ui = await setup('inbox')

  await ui.render()
  await ui.click('Show source')
  ui.answerWith(() => Promise.reject(atlasError({ message: 'Unavailable', code: 'not_found' })))
  await ui.click('Open original message')
  assert.match(ui.box.textContent ?? '', /Source unavailable/)
  assert.equal(ui.box.querySelector('blockquote'), null)
  assert.ok(ui.button('Approve once'))
  assert.deepEqual(ui.sent, [])
  assert.deepEqual(ui.links, [])
  await ui.close()
})
