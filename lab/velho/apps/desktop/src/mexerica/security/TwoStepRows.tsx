import { KeyRound, ShieldCheck, Smartphone } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { formatDate } from '../../views/members/memberRows'
import { LoadFailed } from '../../views/settings/shared'

import { SecurityRow } from './SecurityList'
import { unavailableText } from './twoStepText'

import type { MfaStatus } from '../../types'

/** The switch, the authenticator and the recovery codes, once the status is known. */
export function TwoStepRows({
  status,
  canTurnOn,
  busy,
  onTurnOn,
  onConfirm,
}: {
  status: MfaStatus
  canTurnOn: boolean
  busy: boolean
  onTurnOn: () => void
  onConfirm: (kind: 'disable' | 'codes') => void
}) {
  const { enabled } = status
  let detail = unavailableText()

  if (enabled) detail = t('On since {date}', { date: formatDate(status.enabledAt ?? '') })
  else if (canTurnOn)
    detail = t(
      'Turn on to ask for a code from an authenticator app or a recovery code after you sign in',
    )

  return (
    <>
      <SecurityRow
        icon={ShieldCheck}
        name={t('Two-step verification')}
        detail={detail}
        action={
          <Switch
            checked={enabled}
            disabled={busy || (!enabled && !canTurnOn)}
            label={t('Two-step verification')}
            onChange={(next) => (next ? onTurnOn() : onConfirm('disable'))}
          />
        }
      />
      <SecurityRow
        icon={Smartphone}
        name={t('Authenticator app')}
        detail={
          enabled
            ? t('Each sign-in asks for the code it shows')
            : t(
                'Set up when you turn on two-step verification, with an app like 1Password or Google Authenticator',
              )
        }
      />
      <SecurityRow
        icon={KeyRound}
        name={t('Recovery codes')}
        detail={
          enabled
            ? t('{n} recovery codes left', { n: status.recoveryCodesRemaining })
            : t('Available once two-step verification is on')
        }
        action={
          enabled && (
            <Button type="button" size="sm" variant="ghost" onClick={() => onConfirm('codes')}>
              {t('New recovery codes')}
            </Button>
          )
        }
      />
    </>
  )
}

/** What the block shows while there is no status to lay out as rows. */
export function TwoStepNotice({
  state,
  onRetry,
  onSignInAgain,
}: {
  state: string
  onRetry: () => void
  onSignInAgain: () => void
}) {
  if (state === 'failed')
    return (
      <div className="py-3">
        <LoadFailed message={t('Couldn’t load two-factor authentication.')} onRetry={onRetry} />
      </div>
    )
  if (state === 'unavailable')
    return (
      <SecurityRow
        icon={ShieldCheck}
        name={t('Two-step verification')}
        detail={t('Two-factor authentication isn’t available on this server yet.')}
      />
    )
  if (state === 'signInAgain')
    return (
      <SecurityRow
        icon={ShieldCheck}
        name={t('Sign in again to turn on two-factor authentication.')}
        detail={t('For your security, this needs a sign-in from the last 10 minutes.')}
        action={
          <Button type="button" size="sm" variant="secondary" onClick={onSignInAgain}>
            {t('Sign out and sign in again')}
          </Button>
        }
      />
    )

  if (state !== 'loading') return null

  return <div aria-busy="true" className="my-3 h-[120px] rounded-lg bg-surface-muted" />
}
