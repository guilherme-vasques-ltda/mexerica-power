import { Bell, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { useReturnReminder } from './useReturnReminder'

export function useReturnReminderCard(...args: Parameters<typeof useReturnReminder>) {
  const reminder = useReturnReminder(...args)

  return reminder ? (
    <section
      data-composer-overlay=""
      aria-label={t('Return reminder')}
      className="mx-4 mb-1.5 rounded-xl border border-line-control/60 bg-surface-raised py-1.5 ps-3 pe-1 text-xs leading-5"
    >
      <div className="flex items-center gap-2">
        <Bell aria-hidden className="size-3.5 shrink-0 text-link" />
        <h3 className="min-w-0 flex-1 font-medium text-main">{t('Return reminder')}</h3>
        <IconButton size="sm" label={t('Dismiss')} icon={<X />} onClick={reminder.dismiss} />
      </div>
      <p role="status" className="whitespace-pre-wrap break-words pb-0.5 pe-2 text-secondary">
        {reminder.note.text}
      </p>
    </section>
  ) : null
}
