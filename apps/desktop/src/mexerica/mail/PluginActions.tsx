// What the E-mail card of the Plugins page offers. It leads to the E-mail page and sets up nothing.
import { t } from '../../i18n'

import { askForMailAccounts, forgetMailAsk, MAIL_PAGE } from './page'
import { useMailAccounts } from './queries'

import type { MailScope } from './client'

/** Says whether an account can be used, which the plugin being on does not. */
export function MailReady({ scope }: { scope: MailScope }) {
  const accounts = useMailAccounts(scope).data

  if (!accounts?.length) return null
  if (accounts.every((account) => account.status === 'reconnect'))
    return <p className="text-status-warning">{t('Reconnect needed')}</p>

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
                {account.status === 'reconnect' && (
                  <span className="text-status-warning"> · {t('Reconnect needed')}</span>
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
    <div className="flex flex-wrap gap-2">
      {open && (
        <button
          className="plugin-button primary"
          onClick={() => {
            forgetMailAsk()
            onSelectPage(MAIL_PAGE)
          }}
        >
          {t('Open Email')}
        </button>
      )}
      <button
        className={open ? 'plugin-button' : 'plugin-button primary'}
        onClick={() => {
          askForMailAccounts()
          onSelectPage(MAIL_PAGE)
        }}
      >
        {t('Set up')}
      </button>
    </div>
  )
}
