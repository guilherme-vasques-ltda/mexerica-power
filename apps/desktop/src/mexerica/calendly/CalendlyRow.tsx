import { ChevronRight } from 'lucide-react'

import { t } from '../../i18n'

import { CalendlyLogo } from './CalendlyLogo'

import type { CalendlyState } from '../../../shared/mexerica/calendly'

/** Calendly in the Calendars page: its state in a word, and a click that opens its own page. */
export function CalendlyRow({ state, onOpen }: { state: CalendlyState; onOpen: () => void }) {
  const count = state.accounts.length
  const attention = state.accounts.some(({ status }) => status === 'reconnect')
  const summary = () => {
    if (attention) return t('Paste a new key')
    if (count > 0) return t('Connected · accounts: {n}', { n: count })

    return state.available
      ? t('See your Calendly meetings and let your Bots share links and book for you.')
      : t('Not available on this server yet')
  }

  return (
    <section className="space-y-2 border-t border-line-control/55 pt-4">
      <h3 className="text-[13px] font-medium text-main">{t('Other calendars')}</h3>
      <button
        type="button"
        className="flex w-full items-center gap-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus motion-reduce:transition-none"
        onClick={onOpen}
      >
        <CalendlyLogo size={28} />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-medium text-main">Calendly</span>
          <span
            className={
              attention ? 'block text-[12px] text-warning' : 'block text-[12px] text-secondary'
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
