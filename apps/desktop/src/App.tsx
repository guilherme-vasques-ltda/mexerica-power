// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Suspense,
  lazy,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'

import { api, onSessionRejected } from './api'
import {
  ACCOUNT_TAKEOVER_ATTR,
  addAccountRequest,
  cancelAddAccount,
  sessionEnded,
  subscribeAddAccount,
  takeSignInNotice,
} from './app/accounts'
import { signOutLocally } from './app/signOutLocally'
import { followLeftAccount } from './app/leaveAccount'
import { enterAs, startupAuth } from './app/startupAuth'
import { ChangeBotAvatarHost } from './components/agent/ChangeBotAvatarHost'
import { BotInterviewHost } from './mexerica/bot-interview/BotInterviewHost'
import { StepUpPrompt } from './components/StepUpPrompt'
import { toast } from './components/ui/toast'
import { CurrentUserContext } from './hooks/useCurrentUser'
import { t } from './i18n'
import { identifyUser, track } from './lib/analytics'
import { LocalPressureNotice } from './mexerica/computers/LocalPressureNotice'
import { useRestartProbe } from './mexerica/desktop-updates/useRestartProbe'
import { UpdatesDialogHost } from './mexerica/desktop-updates/UpdatesDialogHost'
import { PanelErrorBoundary } from './mexerica/error-recovery/PanelErrorBoundary'
import { LegalConsentGate } from './mexerica/legal-consent/LegalConsentGate'
import {
  WorkListMemory,
  createWorkListMemory,
} from './mexerica/projects-area/home/work-list-memory'
import { showLocalLanguageNotice } from './mexerica/settings/language'
import { WhatsNewHost } from './mexerica/whats-new/WhatsNewHost'
import { TerminalKeyQuestion } from './mexerica/terminal-key/TerminalKeyQuestion'
import { AgentSetupHost } from './views/onboarding/setup/AgentSetupHost'
import { BoxPaywallHost } from './views/settings/BoxPaywall'

import type { AuthState } from './app/startupAuth'
import type { AccountSummary } from './types'

const LazyLoginView = lazy(() =>
  import('./views/LoginView').then((m) => ({ default: m.LoginView })),
)
// The workspace (chat panels, markdown renderer, integration dialogs) is the
// bulk of the entry's code but renders only after auth resolves; load it as
// its own chunk so the first paint parses less. Splash covers the gap.
const loadWorkspace = () =>
  import('./app/workspace/Workspace').then((m) => ({ default: m.Workspace }))
const LazyWorkspace = lazy(loadWorkspace)

// Already signed in: fetch the workspace while the session is read, not once
// the first render asks for it. A failed load is shown when it renders.
void startupAuth().then((auth) => {
  if (auth.status === 'authenticated') loadWorkspace().catch(() => undefined)
})

function Splash() {
  return (
    <div className="h-full flex flex-col bg-main">
      <div className="titlebar-drag h-[44px] flex-shrink-0" />
      <div className="flex-1" />
    </div>
  )
}

// Left by an account that had to sign in again on another backend, or whose
// session ended (accounts.ts).
const signInNotice = takeSignInNotice()

export default function App() {
  return (
    <Suspense fallback={<Splash />}>
      <SignedInApp />
    </Suspense>
  )
}

function SignedInApp() {
  const [auth, setAuth] = useState<AuthState>(use(startupAuth()))
  // Signing in to one more account, over the workspace.
  const adding = useSyncExternalStore(subscribeAddAccount, addAccountRequest)
  const signedIn = auth.status === 'authenticated'
  const accountId = signedIn ? auth.user.id : undefined
  const workLists = useMemo(() => (accountId ? createWorkListMemory() : null), [accountId])

  useRestartProbe(adding === null)
  const switching = Boolean(adding?.switching && signedIn)
  // Switching lists every account signed in here, the one in use first among them.
  const [signedInAccounts, setSignedInAccounts] = useState<AccountSummary[]>([])

  useEffect(() => {
    if (!switching) return
    api
      .authListAccounts()
      .then(setSignedInAccounts)
      .catch(() => setSignedInAccounts([]))
  }, [switching])
  // The sign-in screen holds focus, so no shortcut reaches a card behind it.
  const takeFocus = useCallback((el: HTMLDivElement | null) => el?.focus(), [])

  useEffect(() => {
    if (!signedIn) return
    let live = true
    // The backend already ended this session: leave even if the file keeps it.
    // A refusal the sign-in check does not confirm waits for the next one.
    const rejected = () =>
      void sessionEnded(
        () => api.authStatus(),
        t('Your session expired or was signed out. Sign in again to continue.'),
      ).then((ended) => {
        if (ended) void logout(true)
        else if (live) onSessionRejected(rejected)
      })

    onSessionRejected(rejected)

    return () => {
      live = false
      onSessionRejected(null)
    }
  }, [signedIn])

  useEffect(() => {
    if (!signedIn) return

    return api.onAuthUserUpdated((user) => {
      identifyUser(user)
      setAuth((prev) =>
        prev.status === 'authenticated' ? { status: 'authenticated', user } : prev,
      )
    })
  }, [signedIn])

  useEffect(followLeftAccount, [])
  useEffect(showLocalLanguageNotice, [])

  async function logout(rejected = false) {
    if (!rejected && !(await api.authMayLeave())) return
    const undo = signOutLocally()

    try {
      await api.authLogout()
    } catch (e) {
      // Still signed in on this computer: say so, and put this window's drafts
      // back, instead of showing a sign-in screen the next launch would skip.
      // A rejected session leaves anyway.
      if (!rejected && auth.status === 'authenticated') {
        undo(auth.user)
        toast.apiError(t('Could not log out'), e)

        return
      }
    }
    // Every window then reloads (account-leave.ts) and lists the accounts left.
    setAuth({ status: 'anonymous', accounts: [] })
  }

  const signIn = (
    <LazyLoginView
      accounts={auth.status === 'anonymous' ? auth.accounts : switching ? signedInAccounts : []}
      switching={switching}
      notice={adding?.notice ?? signInNotice}
      onCancel={
        adding && signedIn
          ? () => {
              void api.authCancel()
              cancelAddAccount()
            }
          : undefined
      }
      onLogin={(user, method, mfa) => {
        // Who signed in first, so the event is theirs and not the last account's.
        // Its team is none: the workspace behind Add account is the previous
        // account's, and the scope stays as it is for what follows.
        identifyUser(user)
        track('login', { method, mfa, team_id: null })
        cancelAddAccount()
        // Signed in over another account: every window reloads as this one.
        if (!signedIn) void enterAs(user).then(setAuth)
      }}
    />
  )

  if (auth.status === 'anonymous') {
    return (
      <PanelErrorBoundary panel="login" resetKey={signInNotice ?? 'anonymous'}>
        {signIn}
      </PanelErrorBoundary>
    )
  }

  return (
    <CurrentUserContext value={auth.user}>
      {/* Inert behind the sign-in screen: no focus, no keys, nothing to approve. */}
      <div className="contents" inert={adding !== null}>
        <PanelErrorBoundary panel="workspace" resetKey={auth.user.id}>
          <LegalConsentGate userId={auth.user.id} onLogout={() => void logout()}>
            <WorkListMemory value={workLists}>
              <LazyWorkspace
                user={auth.user}
                onUserUpdated={(user) => {
                  identifyUser(user)
                  setAuth({ status: 'authenticated', user })
                }}
                onLogout={() => logout()}
              />
            </WorkListMemory>
            <TerminalKeyQuestion active={adding === null} />
            <UpdatesDialogHost key={auth.user.id} />
            <PanelErrorBoundary panel="whats-new" variant="silent" resetKey={auth.user.id}>
              <WhatsNewHost userId={auth.user.id} />
            </PanelErrorBoundary>
          </LegalConsentGate>
        </PanelErrorBoundary>
        <BoxPaywallHost />
        <AgentSetupHost />
        <ChangeBotAvatarHost />
        <BotInterviewHost />
        <PanelErrorBoundary panel="local-pressure-notice" variant="silent" resetKey={auth.user.id}>
          <LocalPressureNotice active={adding === null} />
        </PanelErrorBoundary>
        <StepUpPrompt />
      </div>
      {/* Over the workspace, which stays mounted: Cancel returns to it as it was. */}
      {adding && (
        <div
          ref={takeFocus}
          tabIndex={-1}
          {...{ [ACCOUNT_TAKEOVER_ATTR]: '' }}
          className="fixed inset-0 z-screen bg-main outline-none"
        >
          <PanelErrorBoundary
            panel="add-account"
            variant="modal"
            resetKey={adding.notice ?? 'add-account'}
            onClose={
              signedIn
                ? () => {
                    void api.authCancel()
                    cancelAddAccount()
                  }
                : undefined
            }
          >
            <Suspense fallback={<Splash />}>{signIn}</Suspense>
          </PanelErrorBoundary>
        </div>
      )}
    </CurrentUserContext>
  )
}
