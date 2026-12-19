import { useState } from 'react'

import { LABEL_MAX } from '../../../shared/mexerica/google-calendar'
import { CloudLogo } from '../../components/CloudLogo'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CalendlyRow } from '../calendly/CalendlyRow'
import { useCalendly } from '../calendly/use-calendly'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { LogoFrame } from '../connector-accounts/LogoFrame'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { usePolicyAccess } from '../connector-accounts/use-policy-access'

import { CalendarSwitches } from './CalendarSwitches'
import { FeedSection } from './FeedSection'
import {
  useDisconnectGoogleCalendar,
  useStartGoogleCalendar,
  useUpdateGoogleCalendarAccount,
} from './use-agendas'

import type {
  GoogleCalendarAccount,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar'
import type { AccountView } from '../connector-accounts/types'

const Logo = ({ size }: { size: number }) => (
  <LogoFrame size={size}>
    {(inner) => <CloudLogo provider="google-calendar" size={inner} />}
  </LogoFrame>
)

/**
 * The Calendars page: each Google account with its name, the calendars the Bots may see, the Bots
 * allowed on it and its own disconnect, connecting another account, then calendars by link.
 */
export function AgendasPanel({
  teamId,
  state,
  onOpenCalendly,
}: {
  teamId: string
  state: GoogleCalendarState
  onOpenCalendly: () => void
}) {
  const start = useStartGoogleCalendar(teamId)
  const update = useUpdateGoogleCalendarAccount(teamId)
  const disconnect = useDisconnectGoogleCalendar(teamId)
  const bots = useOwnBots(teamId)
  const access = usePolicyAccess(teamId, state.accounts.length > 0 ? bots : [])
  const [leaving, setLeaving] = useState<GoogleCalendarAccount | null>(null)
  const canConnect = state.google.available
  const calendly = useCalendly(teamId).data ?? null
  const accounts = state.accounts.map((account): AccountView => {
    const key = `google-calendar:${account.id}`
    const reconnect = account.status === 'reconnect'

    return {
      key: account.id,
      name: account.label ?? account.email,
      detail: account.label ? account.email : null,
      status: reconnect
        ? { text: t('Reconnect needed'), attention: true }
        : { text: t('Connected') },
      rename: {
        defaultName: account.email,
        maxLength: LABEL_MAX,
        onSave: (label) =>
          update.mutateAsync({ id: account.id, change: { label: label === '' ? null : label } }),
      },
      actions: reconnect && canConnect && (
        <Button type="button" size="sm" onClick={() => start.mutate()}>
          {t('Reconnect')}
        </Button>
      ),
      disconnect: { disabled: disconnect.isPending, onClick: () => setLeaving(account) },
      ...(access.knows(key)
        ? { access: access.accessFor(key) }
        : { note: t('Your Bots use it only when you ask in a direct conversation with them.') }),
      extra: <CalendarSwitches teamId={teamId} account={account} />,
    }
  })

  return (
    <ConnectorAccountsPage
      logo={<Logo size={40} />}
      smallLogo={<Logo size={28} />}
      name={t('Google Calendar')}
      description={t(
        'Bots use your calendar only when you ask in a direct conversation with them. Inviting people and deleting events with guests is only for you, here in the app.',
      )}
      notice={
        !canConnect &&
        state.accounts.length === 0 && (
          <p className="text-[12px] text-tertiary">{t('Not available on this server yet')}</p>
        )
      }
      accounts={canConnect || state.accounts.length > 0 ? accounts : null}
      bots={bots}
      {...(canConnect && { add: { disabled: start.isPending, onClick: () => start.mutate() } })}
      empty={t('No Google account connected yet.')}
      footnote={t(
        'Each account starts open to your Bots, in direct conversations only. Turn off the ones that should not use it.',
      )}
    >
      {calendly && <CalendlyRow state={calendly} onOpen={onOpenCalendly} />}
      {state.feeds.available && <FeedSection teamId={teamId} feeds={state.feedList} />}
      {access.confirm}
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {email}?', { email: leaving?.label ?? leaving?.email ?? '' })}
        description={t('Your Bots stop seeing these calendars. Nothing is deleted from Google.')}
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
