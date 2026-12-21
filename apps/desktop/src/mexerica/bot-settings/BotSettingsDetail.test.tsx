// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentConversation } from '../../api/agent-types'
import type { ConversationAccessState } from '../../api/window-session-access'

const dom = new Window()
let listed: Partial<AgentConversation>
let owned: boolean
let access: Partial<ConversationAccessState> | undefined

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

mock.module('@tanstack/react-query', () => ({ useQuery: () => ({ data: access }) }))
mock.module('../../components/agent/panel/sessionBypass', () => ({ useBypassControl: () => null }))
mock.module('../../components/channels/BotAccessSection', () => ({ BotAccessSection: () => null }))
mock.module('../../components/channels/botChannel', () => ({
  ownsBot: () => owned,
  openBotChannel: (_team: string, _bot: string, open: (key: string) => void) =>
    open('agent-session:usual-channel'),
}))
mock.module('../../components/channels/BotDetailsCard', () => ({ BotDetailsCard: () => null }))
mock.module('../../components/channels/useBotCredentials', () => ({
  useBotCredentials: () => null,
}))
mock.module('../../components/channels/useBotRuntimeControl', () => ({
  useBotRuntimeControl: () => null,
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [listed] }),
}))
mock.module('../../lib/query/client', () => ({ queryClient: {} }))
mock.module('../../lib/query/team', () => ({ participantsQuery: () => ({}) }))
mock.module('./BotSettingsSections', () => ({ BotSettingsSections: () => null }))

const { createRoot } = await import('react-dom/client')
const { BotSettingsDetail } = await import('./BotSettingsDetail')
const viewer = { id: 'owner', name: 'Teste', username: '', email: '' }

test('the owner can open a direct private Bot chat without changing the usual chat button', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[] = []
  const render = () =>
    act(async () =>
      root.render(
        <BotSettingsDetail
          teamId="team"
          bot="bot"
          user={viewer}
          onBack={() => undefined}
          onOpenConversation={(id) => opened.push(id)}
        />,
      ),
    )
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((el) => el.textContent === label)

  try {
    listed = { sessionId: 'bot', title: 'Bot', agentRuntime: 'mexerica-engine' }
    owned = true
    access = { generalAccess: 'none', participants: [] }
    await render()
    await act(async () => button('Open private chat')?.click())
    await act(async () => button('Open chat')?.click())
    expect(opened).toEqual(['bot', 'usual-channel'])

    access = { generalAccess: 'view', participants: [] }
    await render()
    expect(button('Open private chat')).toBeUndefined()
    access = {
      generalAccess: 'none',
      participants: [{ ...viewer, id: 'other', isOwner: false, role: 'view' }],
    }
    await render()
    expect(button('Open private chat')).toBeUndefined()
    access = { generalAccess: 'none', participants: [] }
    owned = false
    await render()
    expect(button('Open private chat')).toBeUndefined()

    owned = true
    const privateBot = listed

    for (const change of [
      { agentRuntime: 'codex' },
      { archivedAt: '2026-01-01T00:00:00Z' },
      { parentSessionId: 'parent' },
      { readOnly: true },
    ] as const) {
      listed = { ...privateBot, ...change }
      await render()
      expect(button('Open private chat')).toBeUndefined()
      expect(button('Open chat')).toBeDefined()
    }
  } finally {
    await act(async () => root.unmount())
  }
})
