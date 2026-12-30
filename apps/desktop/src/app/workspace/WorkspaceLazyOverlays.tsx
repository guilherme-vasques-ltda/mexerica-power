// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useState } from 'react'

import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'

import type { WorkspaceController } from './useWorkspaceController'
import type { ConfettiBurst } from '../../components/ConfettiBurst'
import type { ShortcutsHelpModal } from '../../components/ShortcutsHelpModal'
import type { UserInfo } from '../../types'
import type { CreateOrJoinTeamView } from '../../views/CreateOrJoinTeamView'
import type { OnboardingFlow } from '../../views/onboarding/OnboardingFlow'
import type { UnknownTeamGate } from '../../views/UnknownTeamGate'
import type { ComponentProps } from 'react'

const CreateOrJoinTeamViewInner = lazy(() =>
  import('../../views/CreateOrJoinTeamView').then((m) => ({ default: m.CreateOrJoinTeamView })),
)
const OnboardingFlowInner = lazy(() =>
  import('../../views/onboarding/OnboardingFlow').then((m) => ({ default: m.OnboardingFlow })),
)
const SettingsPageInner = lazy(() =>
  import('../../views/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const UnknownTeamGateInner = lazy(() =>
  import('../../views/UnknownTeamGate').then((m) => ({ default: m.UnknownTeamGate })),
)
const ShortcutsHelpModalInner = lazy(() =>
  import('../../components/ShortcutsHelpModal').then((m) => ({ default: m.ShortcutsHelpModal })),
)
const ConfettiBurstInner = lazy(() =>
  import('../../components/ConfettiBurst').then((m) => ({ default: m.ConfettiBurst })),
)

export function LazyCreateOrJoinTeamView(props: ComponentProps<typeof CreateOrJoinTeamView>) {
  return (
    <PanelErrorBoundary
      panel="create-or-join-team"
      variant="modal"
      resetKey={props.user.id}
      onClose={props.onClose}
    >
      <Suspense fallback={null}>
        <CreateOrJoinTeamViewInner {...props} />
      </Suspense>
    </PanelErrorBoundary>
  )
}

export function LazyOnboardingFlow(props: ComponentProps<typeof OnboardingFlow>) {
  return (
    <PanelErrorBoundary
      panel="onboarding"
      variant={props.dismissable ? 'modal' : 'panel'}
      className={props.dismissable ? undefined : 'bg-main'}
      resetKey={props.user.id}
      onClose={props.dismissable ? props.onClose : undefined}
    >
      <Suspense
        fallback={
          <div className="fixed inset-0 z-40 sidebar-surface" aria-busy="true">
            <div className="titlebar-drag absolute inset-x-0 top-0 h-11" aria-hidden="true" />
          </div>
        }
      >
        <OnboardingFlowInner {...props} />
      </Suspense>
    </PanelErrorBoundary>
  )
}

export function LazyWorkspaceSettings({
  ws,
  user,
  onUserUpdated,
}: {
  ws: WorkspaceController
  user: UserInfo
  onUserUpdated: (user: UserInfo) => void
}) {
  if (!ws.settingsOpen) return null

  return (
    <PanelErrorBoundary
      panel="settings"
      variant="modal"
      resetKey={`${user.id}:${String(ws.settingsRequest)}`}
      onClose={ws.closeSettings}
    >
      <Suspense
        fallback={
          <div className="fixed inset-0 z-40 flex flex-col bg-main" aria-busy="true">
            <div className="titlebar-drag h-[44px] flex-shrink-0" />
          </div>
        }
      >
        <SettingsPageInner
          key={ws.settingsRequest}
          team={ws.currentTeam}
          user={user}
          initialSection={ws.settingsInitialSection ?? undefined}
          initialFilter={ws.settingsInitialFilter}
          onClose={ws.closeSettings}
          onTeamUpdated={ws.handleTeamUpdated}
          onTeamRemoved={ws.handleTeamRemoved}
          onSignOut={ws.handleLogout}
          onUserUpdated={onUserUpdated}
          onOpenConversation={(sessionId, teamId) => {
            ws.setSettingsOpen(false)
            ws.openConversationInNewTab(sessionId, teamId)
          }}
          onOpenPrivatePage={(url) => {
            const opened = ws.stableOpenNuphosLinkFromChat(url)

            if (opened) ws.setSettingsOpen(false)

            return opened
          }}
          onOpenAgentChat={(prompt, options) => {
            ws.setSettingsOpen(false)
            ws.stableOpenAgentChatWithPrompt(prompt, options)
          }}
          onOpenAuditConversation={ws.openAuditConversation}
          onOpenConnectors={() => {
            ws.setSettingsOpen(false)
            ws.openConnectors()
          }}
          onOpenShortcutsHelp={() => {
            ws.setSettingsOpen(false)
            ws.setShortcutsHelpOpen(true)
          }}
        />
      </Suspense>
    </PanelErrorBoundary>
  )
}

export function LazyUnknownTeamGate(props: ComponentProps<typeof UnknownTeamGate>) {
  return (
    <PanelErrorBoundary
      panel="unknown-team-gate"
      resetKey={props.teams.map((team) => team.id).join(',')}
    >
      <Suspense
        fallback={
          <div className="flex h-full flex-col bg-main">
            <div className="titlebar-drag h-[44px] flex-shrink-0" />
          </div>
        }
      >
        <UnknownTeamGateInner {...props} />
      </Suspense>
    </PanelErrorBoundary>
  )
}

export function LazyShortcutsHelpModal({
  open,
  onClose,
}: ComponentProps<typeof ShortcutsHelpModal>) {
  const [everOpened, setEverOpened] = useState(open)

  if (open && !everOpened) setEverOpened(true)
  if (!everOpened) return null

  return (
    <PanelErrorBoundary panel="shortcuts-help" variant="modal" resetKey={open} onClose={onClose}>
      <Suspense fallback={null}>
        <ShortcutsHelpModalInner open={open} onClose={onClose} />
      </Suspense>
    </PanelErrorBoundary>
  )
}

export function LazyConfettiBurst(props: ComponentProps<typeof ConfettiBurst>) {
  return (
    <PanelErrorBoundary panel="confetti" variant="silent">
      <Suspense fallback={null}>
        <ConfettiBurstInner {...props} />
      </Suspense>
    </PanelErrorBoundary>
  )
}
