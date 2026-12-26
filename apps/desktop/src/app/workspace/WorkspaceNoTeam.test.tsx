// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { TeamInvitation } from '../../types'
import type { OnboardingFlowProps } from '../../views/onboarding/flow/shared'
import type { WorkspaceProps } from './workspaceProps'
import type { ComponentType, ReactNode } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })

for (const [key, value] of Object.entries({
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { useWorkspaceTakeover } = await import('./useWorkspaceTakeover')
const invite = (id: string) =>
  ({
    id,
    teamId: id,
    team: { id, name: id },
    inviteeEmail: 'ana@pomar.example',
  }) as TeamInvitation
const nothing = () => {}
let pending: TeamInvitation[]
let startWithOnboarding: boolean
let creates: number

mock.module('./WorkspaceSplits', () => ({
  WorkspaceSplits: ({ Pane, ...props }: WorkspaceProps & { Pane: ComponentType<WorkspaceProps> }) =>
    createElement(Pane, props),
}))
mock.module('./useWorkspaceTeams', () => ({ useEarlyTeams: (props: WorkspaceProps) => props }))
mock.module('./useWorkspaceTabMigrations', () => ({ useWorkspaceTabMigrations: nothing }))
mock.module('./usePaletteCommand', () => ({ usePaletteCommand: nothing }))
mock.module('./useWorkspaceController', () => ({
  useWorkspaceController: () => {
    const [onboardingActive, setOnboardingActive] = useState(startWithOnboarding)
    const props = {
      teams: [],
      scope: null,
      pendingInvitations: pending,
      teamsLoaded: true,
      onboardingDecided: true,
      onboardingActive,
      setOnboardingActive,
      setOnboardingForced: nothing,
      setSessionSearchOpen: nothing,
      openCreateTeam: () => {
        creates++
      },
    }

    return { ...props, ...useWorkspaceTakeover(props as never) }
  },
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
    <div role="dialog">
      {children}
      {footer}
    </div>
  ),
}))
mock.module('../../components/sidebar/NoTeamSidebar', () => ({
  NoTeamSidebar: ({ pendingInvitations }: { pendingInvitations: TeamInvitation[] }) => (
    <aside>{pendingInvitations.length}</aside>
  ),
}))
mock.module('./WorkspaceLazyOverlays', () => ({
  LazyConfettiBurst: nothing,
  LazyCreateOrJoinTeamView: nothing,
  LazyShortcutsHelpModal: nothing,
  LazyUnknownTeamGate: nothing,
  LazyWorkspaceSettings: nothing,
  LazyOnboardingFlow: ({
    onInvitationsShown,
    pendingInvitations,
    onFinish,
  }: OnboardingFlowProps) => (
    <>
      <button onClick={() => onInvitationsShown?.(pendingInvitations)}>Choose teams</button>
      <button onClick={() => onFinish(null)}>Finish setup</button>
    </>
  ),
}))

const { Workspace } = await import('./Workspace')
const { createRoot } = await import('react-dom/client')

async function mount(onboarding = false) {
  startWithOnboarding = onboarding
  pending = onboarding ? [invite('Pomar')] : []
  creates = 0
  const area = dom.document.createElement('div')

  dom.document.body.append(area)
  const root = createRoot(area as unknown as HTMLElement)
  const render = () =>
    act(async () =>
      root.render(
        createElement(Workspace, {
          user: { id: 'ana' } as never,
          onUserUpdated: nothing,
          onLogout: async () => {},
        }),
      ),
    )

  await render()

  return {
    area,
    render,
    click: (label: string) =>
      act(async () => {
        const button = [...area.querySelectorAll('button')].find(
          (item) => item.textContent === label,
        )

        assert.ok(button, label)
        button.click()
      }),
    close: () => act(() => root.unmount()),
  }
}

test('an empty workspace offers creation and joining once the last team has gone', async () => {
  const ui = await mount()

  try {
    assert.match(ui.area.textContent, /You are not on a team yet/)
    assert.doesNotMatch(ui.area.textContent, /Loading teams/)
    await ui.click('Create or join team')
    assert.equal(creates, 1)
  } finally {
    await ui.close()
  }
})

test('an invitation received during setup is offered once, then remains in the sidebar', async () => {
  const ui = await mount(true)

  try {
    await ui.click('Choose teams')
    pending = [...pending, invite('Horta')]
    await ui.render()
    assert.equal(ui.area.querySelector('[role="dialog"]'), null)
    await ui.click('Finish setup')
    const dialog = ui.area.querySelector('[role="dialog"]')

    assert.ok(dialog)
    assert.match(dialog.textContent, /Horta/)
    assert.doesNotMatch(dialog.textContent, /Pomar/)
    await ui.click('Later')
    await ui.render()
    assert.equal(ui.area.querySelector('[role="dialog"]'), null)
    assert.equal(ui.area.querySelector('aside')?.textContent, '2')
    assert.match(ui.area.textContent, /Accept a team invitation from the sidebar/)
  } finally {
    await ui.close()
  }
})
