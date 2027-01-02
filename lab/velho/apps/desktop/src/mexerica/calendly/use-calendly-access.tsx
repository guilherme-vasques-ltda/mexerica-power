import { t } from '../../i18n'
import { useEffectsAccess } from '../connector-accounts/use-effects-access'

import { useCalendlyBot } from './use-calendly'

import type { CalendlyAccount } from '../../../shared/mexerica/calendly'
import type { EffectHints } from '../ConnectionPolicyConfirm'

/** What each action does on Calendly; booking, moving and cancelling e-mail the guests. */
const calendlyHints = (): EffectHints => ({
  read: t('Sees your meetings, guests and open times.'),
  create: t('Books meetings and makes single-use links. Calendly e-mails the guest.'),
  edit: t(
    'Moves meetings to a new time and marks who did not show up. Calendly e-mails the guest.',
  ),
  delete: t('Cancels meetings. Calendly e-mails the guests, and there is no undo.'),
})

/** Per Bot access to the person's Calendly accounts; each change writes one Bot on one account. */
export function useCalendlyAccess(teamId: string) {
  const set = useCalendlyBot(teamId)
  const { accessFor, confirm } = useEffectsAccess({
    service: 'calendly',
    hints: calendlyHints(),
    busy: set.isPending,
    write: (id, botId, effects) => set.mutate({ id, botId, effects }),
  })

  return {
    accessFor: (account: CalendlyAccount) =>
      accessFor({ ...account, usable: account.status === 'active' }),
    confirm,
  }
}
