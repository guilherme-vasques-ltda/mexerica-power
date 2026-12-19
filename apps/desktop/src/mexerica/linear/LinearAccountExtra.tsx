import { Check } from 'lucide-react'

import { LINEAR_VERBS } from '../../../shared/mexerica/linear'
import { t } from '../../i18n'

import { LinearNewBots } from './LinearNewBots'

import type { LinearAccountView, LinearVerb } from '../../../shared/mexerica/linear'

/** What sits under an account's header: the success notice, the personal-account line and new-Bots. */
export function LinearAccountExtra({
  account,
  justAdded,
  grants,
  pending,
  onNewBots,
}: {
  account: LinearAccountView
  justAdded: boolean
  grants: boolean
  pending: boolean
  onNewBots: (verbs: LinearVerb[]) => void
}) {
  const notice = justAdded ? (
    <p role="status" className="flex items-start gap-2 text-[12.5px] text-main">
      <Check aria-hidden size={15} strokeWidth={2.4} className="mt-0.5 flex-none text-success" />
      <span>
        {t('Account connected. Your Bots can already use it; turn off below what you do not want.')}
      </span>
    </p>
  ) : null
  const personalNote =
    account.source === 'workspace' ? null : (
      <p className="text-[12px] text-tertiary">
        {t('Only used when you talk directly to the Bot.')}
      </p>
    )
  const newBots = grants ? (
    <LinearNewBots
      verbs={LINEAR_VERBS.filter((verb) => account.newBots.includes(verb))}
      disabled={account.status !== 'active' || pending}
      onChange={onNewBots}
    />
  ) : null

  return (
    <div className="space-y-3">
      {notice}
      {personalNote}
      {newBots}
    </div>
  )
}
