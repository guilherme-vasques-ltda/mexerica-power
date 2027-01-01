// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The places an approval is answered, drawn for a test.
import { Window } from 'happy-dom'
import { act } from 'react'

import { applyEvent } from '../../components/agent/panel/applyEvent'
import { AuthorizationActionContext } from '../../components/agent/panel/parts'
import { ToolPartView } from '../../components/agent/panel/ToolPartView'
import { BotChatToolApproval } from '../../components/channels/BotChatToolApproval'
import { ToolApprovalCard } from '../../views/inbox/ToolApprovalCard'

import type { AgentConversation } from '../../api/agent-types'
import type { ToolPart } from '../../components/agent/panel/parts'
import type { Payment } from '../payment-card/payment-field'
import type { ReactElement } from 'react'

export type Asked = { title: string; description?: string; input?: unknown; payment?: Payment }

/** What the card says, once drawn in a window of its own. */
export async function textOf(card: ReactElement) {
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
  const { createRoot } = await import('react-dom/client')
  const box = dom.document.createElement('div')

  dom.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)

  act(() => root.render(card))
  const text = box.textContent ?? ''

  act(() => root.unmount())

  return text
}

export const SURFACES = {
  chat: ({ title, description = '', input, payment }: Asked) => (
    <BotChatToolApproval
      teamId="team"
      botId="bot"
      botName="Nina"
      approval={{ waitId: 'w', toolCallId: 'c', title, description, input, payment, at: 1 }}
    />
  ),
  inbox: ({ title, description, input, payment }: Asked) => (
    <ToolApprovalCard
      teamId="team"
      row={{
        conversation: { sessionId: 'bot', title: 'Nina' } as AgentConversation,
        bot: undefined,
        request: {
          id: 'tool-approval:w',
          category: 'tool-approval',
          question: `Authorization required — ${title}`,
          approvalTitle: title,
          body: description,
          input,
          payment,
          toolCallId: 'c',
          askedAt: '2026-12-22T09:00:00Z',
          status: 'open',
        },
      }}
      onOpenSource={() => {}}
    />
  ),
}

/** The step as the conversation holds it, from the events the server sends. */
export function live(
  toolName: string,
  input: unknown,
  title?: string,
  approvalId = 'openab:w',
  payment?: unknown,
) {
  const step = applyEvent([], {
    type: 'tool-input-available',
    toolCallId: 'c',
    toolName,
    input,
  } as never)

  return applyEvent(step, {
    type: 'tool-approval-request',
    toolCallId: 'c',
    approvalId,
    source: 'openab',
    title,
    payment,
  } as never)[0] as ToolPart
}

export const inConversation = (part: ToolPart) =>
  textOf(
    <AuthorizationActionContext.Provider
      value={{ activeToolCallId: 'c', readOnly: false, decide: () => {} }}
    >
      <ToolPartView part={part} now={0} />
    </AuthorizationActionContext.Provider>,
  )
