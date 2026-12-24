// What the E-mail card of the Plugins page offers. It leads to the E-mail page and sets up nothing.
import { openInApp } from '../../app/workspace/openInApp'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

import { askForMailAccounts, forgetMailAsk, MAIL_PAGE } from './page'
import { useMailAccounts } from './queries'

import type { MailScope } from './client'

const openPage = (teamId: string) =>
  openInApp(pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, MAIL_PAGE)).href)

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
              </span>
            ))
          : t('No account connected yet.')}
      </dd>
    </>
  )
}

export function MailActions({ teamId, active }: { teamId: string; active: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {active && (
        <button
          className="plugin-button primary"
          onClick={() => {
            forgetMailAsk()
            openPage(teamId)
          }}
        >
          {t('Open Email')}
        </button>
      )}
      <button
        className={active ? 'plugin-button' : 'plugin-button primary'}
        onClick={() => {
          askForMailAccounts()
          openPage(teamId)
        }}
      >
        {t('Set up')}
      </button>
    </div>
  )
}
