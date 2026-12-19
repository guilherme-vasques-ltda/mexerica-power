import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { CalendlyPage } from '../calendly/CalendlyPage'
import { CalendlyRow } from '../calendly/CalendlyRow'
import { useCalendly } from '../calendly/use-calendly'

import { FeedSection } from './FeedSection'
import { GoogleAccountRow } from './GoogleAccountRow'
import { useStartGoogleCalendar } from './use-agendas'

import type { GoogleCalendarState } from '../../../shared/mexerica/google-calendar'

/** The Calendars screen: Google accounts with what the Bots may see, then calendars by link. */
export function AgendasPanel({ teamId, state }: { teamId: string; state: GoogleCalendarState }) {
  const start = useStartGoogleCalendar(teamId)
  const canConnect = state.google.available
  const calendly = useCalendly(teamId).data ?? null
  const [calendlyOpen, setCalendlyOpen] = useState(false)

  if (calendlyOpen && calendly) {
    return <CalendlyPage teamId={teamId} state={calendly} onBack={() => setCalendlyOpen(false)} />
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2.5">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[13.5px] font-semibold text-main">{t('Google Calendar')}</h3>
          {canConnect && (
            <Button
              type="button"
              size="sm"
              disabled={start.isPending}
              onClick={() => start.mutate()}
            >
              {t('Connect Google Calendar')}
            </Button>
          )}
        </div>
        <p className="text-[12.5px] text-secondary">
          {t(
            'Bots use your calendar only when you ask in a direct conversation with them. Inviting people and deleting events with guests is only for you, here in the app.',
          )}
        </p>
        {state.accounts.length === 0 ? (
          <p className="text-[12px] text-tertiary">
            {canConnect
              ? t('No Google account connected yet.')
              : t('Not available on this server yet')}
          </p>
        ) : (
          <ul className="space-y-2">
            {state.accounts.map((account) => (
              <GoogleAccountRow
                key={account.id}
                teamId={teamId}
                account={account}
                canConnect={canConnect}
                onReconnect={() => start.mutate()}
              />
            ))}
          </ul>
        )}
      </section>
      {calendly && (
        <CalendlyRow teamId={teamId} state={calendly} onOpen={() => setCalendlyOpen(true)} />
      )}
      {state.feeds.available && <FeedSection teamId={teamId} feeds={state.feedList} />}
    </div>
  )
}
