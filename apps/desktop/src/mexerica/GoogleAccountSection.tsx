import { useCallback, useEffect, useState } from 'react'

import { api } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { SectionHeader } from '../views/settings/shared'

import type { GoogleLinkStatus } from './google-link'

const card = 'rounded-lg border border-line-control/70 bg-surface px-4 py-3.5'

/** Settings → Account → Google: connect or disconnect Google on the account you are signed in to. */
export function GoogleAccountSection({ email }: { email: string }) {
  const [status, setStatus] = useState<GoogleLinkStatus | 'loading' | 'failed'>('loading')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const refresh = useCallback(() => {
    void api
      .atlasGoogleLinkStatus()
      .then(setStatus)
      .catch(() => setStatus('failed'))
  }, [])

  useEffect(refresh, [refresh])

  async function connect() {
    setBusy(true)
    try {
      await api.atlasConnectGoogle()
      toast.success(t('Google connected'))
    } catch (err) {
      toast.apiError(t('Could not connect Google'), err)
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
      toast.apiError(t('Could not disconnect Google'), err)
    } finally {
      setBusy(false)
      refresh()
    }
  }

  return (
    <div>
      <SectionHeader
        title={t('Google')}
        description={t(
          'Connect Google to sign in with one click. Signing in with the email code keeps working.',
        )}
      />
      {status === 'loading' && (
        <div aria-busy="true" className="h-[72px] rounded-lg bg-state-selected" />
      )}
      {status === 'failed' && (
        <p className="text-[12.5px] text-tertiary">
          {t('Could not load Google sign-in.')}{' '}
          <Button type="button" size="sm" variant="secondary" onClick={refresh}>
            {t('Retry')}
          </Button>
        </p>
      )}
      {typeof status === 'object' && !status.available && !status.linked && (
        <p className="text-[12.5px] text-tertiary">
          {t('Google sign-in is not turned on for this server.')}
        </p>
      )}
      {typeof status === 'object' && (status.available || status.linked) && (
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
