import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { AuthorizationApprovalActions } from '../../components/agent/panel/AuthorizationActions'
import { applyEvent } from '../../components/agent/panel/applyEvent'
import { AuthorizationActionContext } from '../../components/agent/panel/parts'
import { BotChatToolApproval } from '../../components/channels/BotChatToolApproval'
import { pendingToolApprovals } from '../../components/channels/toolApprovals'
import { ToolApprovalCard } from '../../views/inbox/ToolApprovalCard'

import type { AgentApprovalCard } from '../../api/agent-input-request'
import type { AgentConversation } from '../../api/agent-types'
import type { ToolPart } from '../../components/agent/panel/parts'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

type Answer = () => Promise<unknown>

const TEXT = 'It deletes the folder.\n\nNothing changes otherwise.\n\nLike emptying a bin.'

/** The same waiting call on the three cards that ask for it, with every call that would decide it. */
const SURFACES = {
  panel: (explainable: boolean, decided: unknown[]) =>
    createElement(
      AuthorizationActionContext.Provider,
      {
        value: {
          activeToolCallId: 'call-1',
          readOnly: false,
          decide: (...args) => void decided.push(args),
          explain: (id) => window.api.agentExplainToolApproval('bot-1', id, 'team', 'en'),
        },
      },
      createElement(AuthorizationApprovalActions, {
        toolCallId: 'call-1',
        ...(explainable && { explainId: 'wait-1' }),
      }),
    ),
  chat: (explainable: boolean) =>
    createElement(BotChatToolApproval, {
      teamId: 'team',
      botId: 'bot-1',
      approval: {
        waitId: 'wait-1',
        toolCallId: 'call-1',
        title: 'Bash',
        description: '',
        input: { command: 'ls' },
        at: 1,
        persistent: true,
        ...(explainable && { explainable: true }),
      },
    }),
  inbox: (explainable: boolean) =>
    createElement(ToolApprovalCard, {
      teamId: 'team',
      row: {
        conversation: { sessionId: 'bot-1', title: 'Store Bot' } as AgentConversation,
        bot: undefined,
        request: {
          id: 'tool-approval:wait-1',
          category: 'tool-approval',
          question: 'Authorization required',
          approvalTitle: 'Delete repository',
          toolCallId: 'call-1',
          approvalWaitId: 'wait-1',
          approvalExplainable: explainable || undefined,
          askedAt: '2026-12-22T09:00:00Z',
          status: 'open',
        },
      },
      onOpenSource: () => {},
    }),
}

async function open(surface: keyof typeof SURFACES, explainable: boolean, answers: Answer[] = []) {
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
  const asked: unknown[][] = []
  const decided: unknown[] = []

  Object.assign(dom, {
    api: {
      agentExplainToolApproval: (...args: unknown[]) => {
        asked.push(args)

        return answers.shift()!()
      },
      agentDecideToolApproval: (...args: unknown[]) => {
        decided.push(args)

        return Promise.resolve({ ok: true })
      },
    },
  })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(SURFACES[surface](explainable, decided)))
  const button = (label: RegExp) =>
    [...container.querySelectorAll('button')].find((entry) => label.test(entry.textContent ?? ''))

  return {
    asked,
    decided,
    text: () => container.textContent ?? '',
    ask: () => button(/I don't understand/),
    /** What stands under the text: the button, or the place it keeps, both as tall. */
    place: () => container.querySelector('[data-approval-explain]')?.lastElementChild?.classList,
    choices: () => [button(/^Approve/)?.disabled, button(/^(Deny|Not now)$/)?.disabled],
    close: () => act(() => root.unmount()),
  }
}

for (const surface of ['panel', 'chat', 'inbox'] as const) {
  test(`${surface}: two taps ask once, and the card keeps both choices`, async () => {
    const reply = Promise.withResolvers<unknown>()
    const card = await open(surface, true, [
      () => reply.promise,
      () => Promise.resolve({ text: TEXT, more: false }),
    ])
    const button = card.ask()

    assert.ok(button)
    assert.ok(card.place()?.contains('h-8'))
    await act(async () => {
      button.click()
      button.click()
    })
    assert.deepEqual(card.asked, [['bot-1', 'wait-1', 'team', 'en']])
    assert.equal(card.ask(), undefined)
    assert.ok(card.place()?.contains('h-8'))
    assert.match(card.text(), /The request stays open/)
    assert.deepEqual(card.choices(), [false, false])

    await act(async () => reply.resolve({ text: TEXT, more: true }))
    assert.match(card.text(), /In other words.*deletes the folder.*the choice is yours/s)
    assert.deepEqual(card.choices(), [false, false])
    await act(async () => card.ask()?.click())
    assert.equal(card.ask(), undefined)
    assert.ok(card.place()?.contains('h-8'))
    assert.match(card.text(), /deletes the folder/)
    assert.deepEqual(card.choices(), [false, false])
    assert.deepEqual(card.decided, [])
    await card.close()
  })

  test(`${surface}: a failure can be tried again; without an AI it says so`, async () => {
    const refusal = 'x __ATLAS_API_ERROR__{"message":"x","code":"approval_explain_no_model"}'
    const card = await open(surface, true, [
      () => Promise.reject(new Error('offline')),
      () => Promise.reject(new Error(refusal)),
    ])

    await act(async () => card.ask()?.click())
    assert.match(card.text(), /Could not ask for an explanation/)
    await act(async () => card.ask()?.click())
    assert.match(card.text(), /No connected AI can explain this/)
    assert.ok(card.place()?.contains('h-8'))
    assert.equal(card.ask(), undefined)
    assert.deepEqual(card.choices(), [false, false])
    assert.deepEqual(card.decided, [])
    await card.close()
  })

  test(`${surface}: a server without it shows no button`, async () => {
    const card = await open(surface, false)

    assert.equal(card.ask(), undefined)
    assert.deepEqual(card.choices(), [false, false])
    await card.close()
  })
}

test('only what the server says can be explained is offered', () => {
  const part: ToolPart = {
    type: 'tool',
    toolCallId: 'call-1',
    toolName: 'Bash',
    state: 'input-available',
  }
  const event = { type: 'tool-approval-request', toolCallId: 'call-1', approvalId: 'openab:wait-1' }
  const approvalOf = (extra: object) =>
    (applyEvent([part], { ...event, ...extra })[0] as ToolPart).approval

  assert.equal(approvalOf({ explainable: true })?.explainable, true)
  assert.equal(approvalOf({})?.explainable, undefined)

  const runtime = {
    state: 'active',
    requests: [{ waitId: 'wait-1', kind: 'agent-permission', ref: 'call-1', createdAt: 1 }],
  } as RuntimeExecution
  const card: AgentApprovalCard = {
    waitId: 'wait-1',
    toolCallId: 'call-1',
    toolName: 'bash',
    askedAt: '2026-12-22T09:00:00Z',
    status: 'waiting',
    canAnswer: true,
  }
  const listed = (extra: object) => pendingToolApprovals(runtime, [{ ...card, ...extra }])[0]

  assert.equal(listed({ explainable: true })?.explainable, true)
  assert.equal(listed({})?.explainable, undefined)
})
