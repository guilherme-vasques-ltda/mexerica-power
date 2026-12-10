import { useCallback, useEffect, useState } from 'react'

import { api } from '../api'
import { parseAtlasError } from '../api/errors'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { SectionHeader } from '../views/settings/shared'

import type { AccountSocialLink, GoogleLinkStatus } from './google-link'

const card = 'rounded-lg border border-line-control/70 bg-surface px-4 py-3.5'

function needsRecentSignIn(err: unknown): boolean {
  const { code } = parseAtlasError(err)

  return code === 'reauth_required' || code === 'session_required'
}

/** Settings → Account → Google: connect or disconnect Google on the account you are signed in to. */
export function GoogleAccountSection({
  email,
  onSignOut,
}: {
  email: string
  onSignOut: () => void
}) {
  const [status, setStatus] = useState<GoogleLinkStatus | 'loading' | 'failed'>('loading')
  const [providers, setProviders] = useState<AccountSocialLink[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [signInAgain, setSignInAgain] = useState(false)
  const showLegacyGoogle =
    !providers ||
    (typeof status === 'object' &&
      status.linked &&
      !providers.some(({ provider }) => provider === 'google'))

  const refresh = useCallback(() => {
    void api
      .atlasGoogleLinkStatus()
      .then(setStatus)
      .catch(() => setStatus('failed'))
    void api
      .mexericaAccountSocialLinks()
      .then(setProviders)
      .catch(() => setProviders(null))
  }, [])

  useEffect(refresh, [refresh])

  async function connect(provider?: AccountSocialLink) {
    setBusy(true)
    try {
      if (provider) {
        await api.mexericaConnectAccountSocialLink(provider.provider)
        toast.success(t('Sign-in method connected'))
      } else {
        await api.atlasConnectGoogle()
        toast.success(t('Google connected'))
      }
    } catch (err) {
      if (needsRecentSignIn(err)) setSignInAgain(true)
      else
        toast.apiError(
          provider ? t('Could not connect sign-in method') : t('Could not connect Google'),
          err,
        )
    } finally {
      setBusy(false)
      refresh()
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      await api.atlasDisconnectGoogle()
      toast.success(t('Google disconnected'))
    } catch (err) {
      if (needsRecentSignIn(err)) setSignInAgain(true)
      else toast.apiError(t('Could not disconnect Google'), err)
    } finally {
      setBusy(false)
      refresh()
    }
  }

  return (
    <div>
      <SectionHeader
        title={providers ? t('Sign-in methods') : t('Google')}
        description={
          providers
            ? t('Connect a sign-in method by confirming a code sent to your email.')
            : t(
                'Connect Google to sign in with one click. Signing in with the email code keeps working.',
              )
        }
      />
      {signInAgain && (
        <div className={`${card} mb-3`}>
          <p className="text-[13px] text-main">
            {providers
              ? t('Sign out and sign in again to change sign-in methods.')
              : t('Sign out and sign in again to connect or disconnect Google.')}
          </p>
          <p className="mt-1 text-[12.5px] text-tertiary">
            {t('For your security, this needs a sign-in from the last 10 minutes.')}
          </p>
          <Button type="button" size="sm" className="mt-3" onClick={onSignOut}>
            {t('Sign out and sign in again')}
          </Button>
        </div>
      )}
      {!providers && status === 'loading' && (
        <div aria-busy="true" className="h-[72px] rounded-lg bg-state-selected" />
      )}
      {!providers && status === 'failed' && (
        <p className="text-[12.5px] text-tertiary">
          {t('Could not load Google sign-in.')}{' '}
          <Button type="button" size="sm" variant="secondary" onClick={refresh}>
            {t('Retry')}
          </Button>
        </p>
      )}
      {!providers && typeof status === 'object' && !status.available && !status.linked && (
        <p className="text-[12.5px] text-tertiary">
          {t('Google sign-in is not turned on for this server.')}
        </p>
      )}
      {showLegacyGoogle && typeof status === 'object' && (status.available || status.linked) && (
        <div className={`${card} flex items-center gap-4`}>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium text-main">
              {status.linked
                ? t('Google is connected to this account.')
                : t('Google is not connected.')}
            </p>
            {!status.linked && (
              <p className="mt-0.5 text-[12.5px] text-tertiary">
                {t('Use the Google account that has the email {email}.', { email })}
              </p>
            )}
          </div>
          {status.linked ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t('Disconnect Google')}
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={busy} onClick={() => void connect()}>
              {t('Connect Google')}
            </Button>
          )}
        </div>
      )}
      {providers?.map((provider) => (
        <div key={provider.provider} className={`${card} mb-2 flex items-center gap-4`}>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium text-main">{provider.name}</p>
            <p className="mt-0.5 text-[12.5px] text-tertiary">
              {provider.linked ? t('Connected') : t('Not connected')}
            </p>
          </div>
          {!provider.linked ? (
            <Button type="button" size="sm" disabled={busy} onClick={() => void connect(provider)}>
              {t('Connect')}
            </Button>
          ) : (
            provider.provider === 'google' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                {t('Disconnect Google')}
              </Button>
            )
          )}
        </div>
      ))}
      <ConfirmDialog
        open={confirming}
        title={t('Disconnect Google?')}
        description={t(
          'You can still sign in with the email code, and connect Google again whenever you want.',
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={() => void disconnect()}
        onClose={() => setConfirming(false)}
      />
    </div>
  )
}
