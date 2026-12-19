import { ChevronRight } from 'lucide-react'

import { t } from '../../i18n'
import { ConnectionLogo } from '../composio/ConnectionLogo'

import type { CalendlyState } from '../../../shared/mexerica/calendly'

/** Calendly in the Calendars page: its state in a word, and a click that opens its own page. */
export function CalendlyRow({
  teamId,
  state,
  onOpen,
}: {
  teamId: string
  state: CalendlyState
  onOpen: () => void
}) {
  const count = state.accounts.length
  const attention = state.accounts.some(({ status }) => status === 'reconnect')
  const summary = () => {
    if (attention) return t('Reconnect needed')
    if (count > 0) return t('Connected · accounts: {n}', { n: count })

    return state.available ? t('Not connected') : t('Not available on this server yet')
  }

  return (
    <section className="space-y-2.5">
      <h3 className="text-[13.5px] font-semibold text-main">Calendly</h3>
      <button
        type="button"
        className="flex w-full items-center gap-3 rounded-xl border border-line-subtle px-3 py-2 text-left outline-none hover:bg-surface-sunken/60 focus-visible:ring-1 focus-visible:ring-line-focus"
        onClick={onOpen}
      >
        <ConnectionLogo teamId={teamId} toolkit="calendly" name="Calendly" size={24} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-main">Calendly</span>
          <span
            className={
              attention ? 'block text-[12px] text-warning' : 'block text-[12px] text-tertiary'
            }
          >
            {summary()}
          </span>
        </span>
        <ChevronRight aria-hidden size={16} className="text-tertiary" />
      </button>
    </section>
  )
}
