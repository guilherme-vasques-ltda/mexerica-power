// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

let shareable: boolean | undefined
let readRoster: (team: string) => Promise<{ id: string }[]> = async (_team: string) => []

mock.module('../../api.ts', () => ({
  api: {
    atlasListTeamMembers: (team: string) => readRoster(team),
    agentGetConversationParticipants: async () => ({
      generalAccess: 'none',
      ...(shareable === undefined ? {} : { shareable }),
      participants: [
        { id: 'owner', name: 'Ada', email: '', avatarURL: '', isOwner: true, role: 'owner' },
      ],
    }),
  },
}))

mock.module('./useTeamDirectory', () => ({ useTeamDirectory: () => {} }))
mock.module('../ui/toast', () => ({ toast: { apiError: () => {} } }))

const dom = new Window()
// The app's modules read browser globals as they load: every one the window has, once.
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

async function render(chat = false) {
  const { SessionParticipants } = await import('./SessionParticipants')
  const { createRoot } = await import('react-dom/client')
  const document = dom.document as unknown as Document
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  await act(async () =>
    root.render(
      createElement(SessionParticipants, {
        sessionId: 's',
        teamId: 'team',
        channel: chat ? { agents: [], ownerId: 'owner', onAgentsChange: () => {} } : undefined,
        currentUserId: 'owner',
        canManage: true,
      }),
    ),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  const button = container.querySelector('button')

  assert.equal(button?.getAttribute('aria-label'), button?.title)
  await act(() => root.unmount())

  return button?.title
}

test('Share shows only on what may be shared, and on servers that do not say', async () => {
  shareable = true
  assert.equal(await render(), 'Add people')
  assert.equal(await render(true), 'Members')
  shareable = undefined
  assert.equal(await render(), 'Add people', 'an older server never says, and kept Share')
  shareable = false
  assert.equal(await render(), undefined, 'a Bot or what an agent opened offers no Share')
  assert.equal(await render(true), undefined)
})

test('reopening refreshes the roster and an earlier team cannot replace the current list', async () => {
  const { useInviteRoster } = await import('../../mexerica/groups/useInviteRoster')
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const delayed = Promise.withResolvers<{ id: string }[]>()
  let current = 'Ada'

  readRoster = async (team) => (team === 'slow-team' ? delayed.promise : [{ id: current }])
  function Probe({ team, open }: { team: string; open: boolean }) {
    const { members } = useInviteRoster(team, open)

    return members?.map((member) => member.id).join(',') ?? ''
  }

  const renderRoster = async (team: string, open = true) => {
    await act(async () => root.render(<Probe team={team} open={open} />))
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  }

  try {
    await renderRoster('initial')
    assert.equal(container.textContent, 'Ada')
    await renderRoster('initial', false)
    current = 'Eva'
    await renderRoster('initial')
    assert.equal(container.textContent, 'Eva')
    await renderRoster('slow-team')
    assert.equal(container.textContent, '')
    current = 'Ben'
    await renderRoster('next')
    await act(async () => delayed.resolve([{ id: 'Ada' }]))
    assert.equal(container.textContent, 'Ben')
  } finally {
    await act(() => root.unmount())
  }
})
