// What the E-mail card of the Plugins page offers. It leads to the E-mail page and sets up nothing.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { describeMailError } from './errors'
import { askForMailAccounts, forgetMailAsk, MAIL_PAGE } from './page'
import { useMailAccounts } from './queries'
import { refusalOf } from './refusals'

import type { MailScope } from './client'
import type { MailAccount } from '../../../shared/mexerica/mail-contract'

/** Why an account cannot be used now, from what the server's records say of it. */
function lostLabel(account: MailAccount) {
  if (account.status === 'reconnect') return t('Reconnect needed')

  return refusalOf(account, {}) && t('Turned off')
}

/** Says whether an account can be used, which the plugin being on does not. */
export function MailReady({ scope }: { scope: MailScope }) {
  const accounts = useMailAccounts(scope).data

  if (!accounts?.length) return null
  const lost = accounts.map(lostLabel)

  if (lost.every(Boolean))
    return (
      <p className="text-status-warning">
        {lost.includes(t('Reconnect needed'))
          ? t('Reconnect needed')
          : describeMailError('mail_gmail_off')}
      </p>
    )

  return <p className="text-secondary">{t('Ready to use.')}</p>
}

/** The accounts of the person, as the E-mail page lists them. Nothing while not known. */
export function MailAccountsFact({ scope }: { scope: MailScope }) {
  const accounts = useMailAccounts(scope).data

  if (!accounts) return null

  return (
    <>
      <dt>{t('Accounts')}</dt>
      <dd>
        {accounts.length
          ? accounts.map((account) => (
              <span key={account.id} className="block">
                {account.address}
                {lostLabel(account) && (
                  <span className="text-status-warning"> · {lostLabel(account)}</span>
                )}
              </span>
            ))
          : t('No account connected yet.')}
      </dd>
    </>
  )
}

/** Goes to the E-mail page the way the sidebar does, so Back returns to Plugins. */
export function MailActions({
  scope,
  active,
  onSelectPage,
}: {
  scope: MailScope
  active: boolean
  onSelectPage: (page: string) => void
}) {
  // With no account both would land on the same form.
  const empty = useMailAccounts(scope).data?.length === 0
  const open = active && !empty

  return (
    <>
      <Button
        variant={open ? 'secondary' : 'primary'}
        onClick={() => {
          askForMailAccounts()
          onSelectPage(MAIL_PAGE)
        }}
      >
        {t('Set up')}
      </Button>
      {open && (
        <Button
          onClick={() => {
            forgetMailAsk()
            onSelectPage(MAIL_PAGE)
          }}
        >
          {t('Open Email')}
        </Button>
      )}
    </>
  )
}
