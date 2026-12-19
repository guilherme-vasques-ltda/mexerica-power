import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { CALENDLY_KEYS_URL, CALENDLY_NAME_MAX } from '../../../shared/mexerica/calendly'
import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { useOwnBots } from '../connector-accounts/use-own-bots'

import { CalendlyConnect } from './CalendlyConnect'
import { CalendlyNotices } from './CalendlyNotices'
import { CalendlyLogo } from './CalendlyLogo'
import { calendlyScopeText } from './copy'
import { useCalendly, useDisconnectCalendly, useRenameCalendly } from './use-calendly'
import { useCalendlyAccess } from './use-calendly-access'

import type { CalendlyAccount, CalendlyState } from '../../../shared/mexerica/calendly'
import type { AccountView } from '../connector-accounts/types'

const MAX_ACCOUNTS = 10

const lowerFirst = (scope: string) => {
  const text = calendlyScopeText(scope)

  return text.charAt(0).toLocaleLowerCase() + text.slice(1)
}

const openCalendly = () => void api.appOpenExternal(CALENDLY_KEYS_URL)

/** What a key without some permissions cannot do, and the way to a key that can. */
function MissingPermissions({ account }: { account: CalendlyAccount }) {
  return (
    <div className="plugin-notice space-y-2" role="status">
      <p className="font-medium text-main">{t('This key is missing permissions')}</p>
      <p>
        {t('Without them, Mexerica cannot do this: {list}.', {
          list: account.missingScopes.map(lowerFirst).join('; '),
        })}
      </p>
      <p>
        {t(
          'In Calendly, create a new key with these permissions ticked, then click Paste a new key here.',
        )}
      </p>
      <Button type="button" size="sm" variant="secondary" onClick={openCalendly}>
        <ExternalLink aria-hidden size={14} />
        {t('Open Calendly')}
      </Button>
    </div>
  )
}

/**
 * The Calendly page in Connectors, with the same layout as every connection: each account of the
 * person with its name, its Bots and its own disconnect, and connecting another with a pasted key.
 */
export function CalendlyPage({ teamId, state }: { teamId: string; state: CalendlyState }) {
  const bots = useOwnBots(teamId)
  const rename = useRenameCalendly(teamId)
  const disconnect = useDisconnectCalendly(teamId)
  const access = useCalendlyAccess(teamId)
  const [leaving, setLeaving] = useState<CalendlyAccount | null>(null)
  const [adding, setAdding] = useState(false)
  const showConnect = state.available && (state.accounts.length === 0 || adding)
  const accounts = state.accounts.map((account): AccountView => {
    const reconnect = account.status === 'reconnect'
    const extra = [
      account.missingScopes.length > 0 && <MissingPermissions key="missing" account={account} />,
      account.orgAdmin === true && (
        <p key="admin" className="text-[12px] text-secondary">
          {t(
            'This key can see the calendar of your whole Calendly organization. Mexerica uses only yours.',
          )}
        </p>
      ),
      account.notices && (
        <CalendlyNotices
          key="notices"
          teamId={teamId}
          account={account}
          notices={account.notices}
        />
      ),
    ].filter(Boolean)

    return {
      key: account.id,
      name: account.name,
      detail: [
        account.calendlyName,
        account.email,
        t('key ending in {tail}', { tail: account.tokenTail }),
      ]
        .filter(Boolean)
        .join(' · '),
      status: reconnect
        ? { text: t('Calendly stopped accepting this key. Paste a new key.'), attention: true }
        : { text: t('Connected') },
      rename: {
        defaultName: 'Calendly',
        maxLength: CALENDLY_NAME_MAX,
        onSave: (name) => rename.mutateAsync({ id: account.id, name: name === '' ? null : name }),
      },
      actions: (reconnect || account.missingScopes.length > 0) && (
        <Button type="button" size="sm" onClick={() => setAdding(true)}>
          {t('Paste a new key')}
        </Button>
      ),
      disconnect: { disabled: disconnect.isPending, onClick: () => setLeaving(account) },
      access: access.accessFor(account),
      ...(extra.length > 0 && { extra: <div className="space-y-3">{extra}</div> }),
    }
  })

  return (
    <ConnectorAccountsPage
      logo={<CalendlyLogo size={40} />}
      smallLogo={<CalendlyLogo size={28} />}
      name="Calendly"
      description={t('See your Calendly meetings and let your Bots share links and book for you.')}
      notice={
        !state.available && (
          <div className="plugin-notice" role="status">
            <p className="font-medium text-main">{t('Not turned on yet')}</p>
            <p>{t('An administrator needs to turn on Calendly on this server.')}</p>
          </div>
        )
      }
      accounts={state.available || accounts.length > 0 ? accounts : null}
      bots={bots}
      {...(state.available &&
        accounts.length > 0 &&
        !adding && {
          add: { disabled: accounts.length >= MAX_ACCOUNTS, onClick: () => setAdding(true) },
        })}
      {...(!showConnect && { empty: t('No account connected yet.') })}
      footnote={`${t(
        'Each account starts with no Bot allowed. A Bot you allow uses it in your conversations and automations, only with what you chose.',
      )} ${t('Read sees your meetings and open times; Create makes single-use booking links.')}`}
    >
      {showConnect && (
        <CalendlyConnect teamId={teamId} scopes={state.scopes} onDone={() => setAdding(false)} />
      )}
      <section className="space-y-1.5 border-t border-line-control/55 pt-3">
        <h3 className="text-[13px] font-medium text-main">{t('Other ways to connect')}</h3>
        <p className="text-[12.5px] text-secondary">
          {t(
            'Calendly is also in Mexerica Plugins. Only this connection shows your meetings in the app and lets you choose what each Bot may do.',
          )}
        </p>
      </section>
      {access.confirm}
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {name}?', { name: leaving?.name ?? 'Calendly' })}
        description={t(
          'Bots lose access to this account right away and Mexerica deletes the key. The key still exists in Calendly: delete it there too if you no longer use it.',
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(null)}
        onConfirm={() => {
          const target = leaving

          setLeaving(null)
          if (target) disconnect.mutate(target)
        }}
      />
    </ConnectorAccountsPage>
  )
}

/** Calendly's page as Connectors opens it: read here, then shown. */
export function CalendlyScreen({ teamId }: { teamId: string }) {
  const state = useCalendly(teamId).data

  if (!state) {
    return (
      <p role="status" className="px-6 text-sm text-secondary">
        {t('Loading…')}
      </p>
    )
  }

  return <CalendlyPage teamId={teamId} state={state} />
}
