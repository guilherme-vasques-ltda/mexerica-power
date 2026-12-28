// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { requestAddAccount } from '../../app/accounts'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { AIConsentStep } from './AIConsentStep'
import { JoinTeamsStep } from './JoinTeamsStep'
import { WakeBergaStep } from './WakeBergaStep'

import type { OnboardingFlowProps } from './flow/shared'
import type { DiscoverableTeam } from '../../types'

/**
 * Onboarding v4: legal AI consent notice, the teams already waiting for this account
 * (joining one lands there), then "Wake up Berga" in a team of its own (connect an AI subscription or key,
 * auto-skip if an AI is already connected, or explore the workspace freely without connecting AI).
 */
export function OnboardingFlow({
  user,
  dismissable,
  onClose,
  onCreateWorkspace,
  pendingInvitations,
  onInvitationsShown,
  onAcceptInvitation,
  onJoinDiscoverableTeam,
  onLogout,
  onFinish,
}: OnboardingFlowProps) {
  const consent = useAIConsent()
  const joining = useTeamsToJoin(consent.state === 'accepted', pendingInvitations.length > 0)

  useEffect(() => {
    if (consent.state === 'accepted' && joining.step === 'join') {
      onInvitationsShown?.(pendingInvitations)
    }
  }, [consent.state, joining.step, onInvitationsShown, pendingInvitations])

  // Dev-forced sessions keep an invisible Esc escape hatch.
  useEffect(() => {
    if (!dismissable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [dismissable, onClose])

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-y-auto sidebar-surface px-6 pb-12 pt-14 text-main [@media(max-height:760px)]:pb-3 [@media(max-height:760px)]:pt-12">
      <div className="titlebar-drag absolute inset-x-0 top-0 h-11" aria-hidden="true" />
      {consent.state !== 'accepted' ? (
        <div className="m-auto w-full">
          {consent.state === 'needed' ? (
            <AIConsentStep onAccepted={consent.accept} onLogout={onLogout} />
          ) : (
            <div className="flex flex-col items-center gap-3">
              {consent.state === 'failed' ? (
                <>
                  <p className="max-w-sm text-center text-[13px] text-secondary">{consent.error}</p>
                  <button
                    type="button"
                    onClick={consent.load}
                    className="rounded-md bg-state-hover px-3 py-1.5 text-[13px] text-main hover:bg-state-selected"
                  >
                    {t('Retry loading consent')}
                  </button>
                </>
              ) : (
                <Loader2 className="h-5 w-5 animate-spin text-tertiary" />
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="m-auto w-full">
          {joining.step === 'loading' ? (
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-tertiary" />
          ) : joining.step === 'join' ? (
            <JoinTeamsStep
              user={user}
              pendingInvitations={pendingInvitations}
              teams={joining.teams}
              onAcceptInvitation={onAcceptInvitation}
              onJoinTeam={onJoinDiscoverableTeam}
              onJoined={onFinish}
              onCreateOwn={joining.skip}
            />
          ) : (
            <WakeBergaStep
              userId={user.id}
              dismissable={dismissable}
              onCreateWorkspace={onCreateWorkspace}
              onFinish={onFinish}
            />
          )}
        </div>
      )}
      {onLogout && (
        // As on iOS: back to sign-in still signed in, where this account can continue.
        <button
          type="button"
          onClick={() => requestAddAccount({ switching: true })}
          className="titlebar-no-drag fixed bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-tertiary transition-colors hover:bg-state-hover hover:text-secondary"
        >
          <LogOut className="h-3.5 w-3.5" strokeWidth={1.8} />
          {t('Switch account')}
        </button>
      )}
    </div>
  )
}

/** Whether the account agreed to the AI notice this build shows; asked once per sign-in. */
function useAIConsent() {
  const [state, setState] = useState<'loading' | 'needed' | 'accepted' | 'failed'>('loading')
  const [error, setError] = useState('')

  const ask = () =>
    api.authAIConsent().then(
      (answer) => setState(answer.accepted ? 'accepted' : 'needed'),
      (err: unknown) => {
        setError(err instanceof Error ? err.message : String(err))
        setState('failed')
      },
    )
  const load = () => {
    setState('loading')
    void ask()
  }

  useEffect(() => {
    void ask()
  }, [])

  return { state, error, load, accept: () => setState('accepted') }
}

/**
 * Whether there are teams to offer before one is created. Decided once, when the domain's teams are
 * read: an invitation that comes later must not take the person out of the next step.
 */
function useTeamsToJoin(ready: boolean, invited: boolean) {
  const [teams, setTeams] = useState<DiscoverableTeam[]>([])
  const [step, setStep] = useState<'loading' | 'join' | 'own'>('loading')
  const decide = useStableCallback((found: DiscoverableTeam[]) => {
    setTeams(found)
    setStep(invited || found.length > 0 ? 'join' : 'own')
  })

  useEffect(() => {
    if (!ready) return
    let active = true

    // A failed read never keeps a new account out: it is offered its invitations alone.
    void api
      .atlasListDiscoverableTeams()
      .catch(() => [])
      .then((found) => {
        if (active) decide(found)
      })

    return () => {
      active = false
    }
  }, [ready, decide])

  return { step, teams, skip: () => setStep('own') }
}
