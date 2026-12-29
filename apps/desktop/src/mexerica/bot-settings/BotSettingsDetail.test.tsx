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
let loaded = true
let failed = false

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
mock.module('../../views/settings/useAdminName', () => ({ useAdminName: () => null }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: loaded ? [listed] : undefined,
    isError: failed,
    refetch: () => {
      failed = false
    },
  }),
}))
mock.module('../../lib/query/client', () => ({ queryClient: {} }))
mock.module('../../lib/query/team', () => ({ participantsQuery: () => ({}) }))
mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('./BotSkills', () => ({ BotSkills: () => null }))
mock.module('./BotSettingsSections', () => ({
  BotSettingsSections: ({ owned, readable }: { owned: boolean; readable: boolean }) => (
    <i data-owned={String(owned)} data-readable={String(readable)} />
  ),
}))
mock.module('./BotEditor', () => ({
  BotEditor: ({ bot, instructions, initialTab }: Record<string, string>) => (
    <form data-editor={bot} data-tab={initialTab}>
      {instructions}
    </form>
  ),
}))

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
          onBack={() => {}}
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

test('only the owner edits, and only once what is saved has arrived', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  let back = 0
  const render = (bot = 'bot') =>
    act(async () =>
      root.render(
        <BotSettingsDetail
          teamId="team"
          bot={bot}
          user={viewer}
          tab="instructions"
          backLabel="Back"
          onBack={() => back++}
          onOpenConversation={undefined}
        />,
      ),
    )
  const editor = () => container.querySelector('[data-editor]')

  try {
    listed = { sessionId: 'bot', title: 'Bot', instructions: 'Be brief.' }
    owned = true
    loaded = false
    await render()
    expect(editor()).toBeNull()

    failed = true
    await render()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load conversations',
    )
    await act(async () => container.querySelector('[role="alert"] button')?.click())
    expect(failed).toBe(false)
    loaded = true
    await render()
    expect(editor()?.getAttribute('data-editor')).toBe('bot')
    expect(editor()?.getAttribute('data-tab')).toBe('instructions')
    expect(editor()?.textContent).toBe('Be brief.')

    owned = false
    await render()
    expect(editor()).toBeNull()
    expect(container.textContent).toContain('Only the owner can edit this Agent.')
    expect(container.textContent).not.toContain('Be brief.')
    const sections = container.querySelector('[data-owned]')

    expect(sections?.getAttribute('data-owned')).toBe('false')
    expect(sections?.getAttribute('data-readable')).toBe('false')

    owned = true
    await render('gone')
    expect(editor()).toBeNull()
    expect(container.textContent).toContain('This Agent is no longer available in this team.')
    const button = [...container.querySelectorAll('button')].find((el) => el.textContent === 'Back')

    await act(async () => button?.click())
    expect(back).toBe(1)
  } finally {
    loaded = true
    await act(async () => root.unmount())
  }
})
