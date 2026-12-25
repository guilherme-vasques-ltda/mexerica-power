// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Signing in to a mail account on its provider's own page. Reading is all it asks unless the person allows more here.
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { mailClient } from './client'
import { mailError } from './errors'
import { onSignInReturn } from './use-sign-in-return'
import { MAIL_ACCESS } from '../../../shared/mexerica/mail-contract'

import type { MailScope } from './client'
import type {
  MailAccess,
  MailAccount,
  SignInProvider,
} from '../../../shared/mexerica/mail-contract'

const COMPANY: Record<SignInProvider, string> = { gmail: 'Google', outlook: 'Microsoft' }
const NAMES: Record<MailAccess, () => string> = {
  read: () => t('Read your email'),
  organize: () => t('Mark, archive and move to the trash'),
  send: () => t('Send the emails you confirm'),
}

export function SignIn({
  scope,
  provider,
  account,
  displayName = '',
  onCancel,
  onDone,
}: {
  scope: MailScope
  provider: SignInProvider
  account?: MailAccount
  displayName?: string
  onCancel?: () => void
  onDone?: () => void
}) {
  const allowed = account?.direct ?? []
  const [access, setAccess] = useState<MailAccess[]>(['read', ...allowed])
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)

  // The browser came back, with an account or without: there is nothing left to finish there.
  useEffect(
    () =>
      onSignInReturn((result) => {
        setWaiting(false)
        if ('account' in result && result.account.id === account?.id) onDone?.()
      }),
    [account?.id, onDone],
  )
  const start = async () => {
    setBusy(true)
    setWaiting(false)
    try {
      await mailClient(scope).signIn({
        provider,
        access: MAIL_ACCESS.filter((each) => access.includes(each)),
        displayName,
        ...(account ? { accountId: account.id } : {}),
      })
      setWaiting(true)
    } catch (error) {
      mailError(t("Couldn't connect the account"), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className="flex flex-col items-start gap-2">
      <legend className="mb-1.5 text-[12px] font-medium text-secondary">
        {t('What Mexerica may do with this account')}
      </legend>
      {MAIL_ACCESS.map((each) => (
        <label key={each} className="flex items-center gap-2 text-[13px] text-primary">
          <Checkbox
            aria-label={NAMES[each]()}
            checked={access.includes(each)}
            disabled={each === 'read' || allowed.includes(each)}
            onCheckedChange={(checked) =>
              setAccess((current) =>
                checked ? [...current, each] : current.filter((item) => item !== each),
              )
            }
          />
          {NAMES[each]()}
        </label>
      ))}
      <p className="text-[12px] text-tertiary">
        {t(
          "You sign in on {provider}'s page, in your browser. Bots get no access to this account.",
          {
            provider: COMPANY[provider],
          },
        )}
      </p>
      {provider === 'outlook' && (
        <p className="text-[12px] text-tertiary">
          {t('With a work or school account, an administrator may have to approve Mexerica first.')}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          size={account ? 'sm' : 'md'}
          variant={account ? 'secondary' : 'primary'}
          disabled={busy}
          onClick={() => void start()}
        >
          {busy ? t('Opening…') : t('Continue with {provider}', { provider: COMPANY[provider] })}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
      </div>
      {waiting && (
        <p className="text-[12.5px] text-secondary" role="status">
          {t('Finish signing in in your browser, then come back here.')}
        </p>
      )}
    </fieldset>
  )
}
