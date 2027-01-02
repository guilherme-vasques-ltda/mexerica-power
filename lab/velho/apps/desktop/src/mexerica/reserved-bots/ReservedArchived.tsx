import { Lock } from 'lucide-react'

import { reservedText } from './texts'
import { useReservedArchived, useReservedOffer } from './use-reserved-bots'

/** Reserved Bots in the archive, under the Bots list: nothing at all when there are none. */
export function ReservedArchived({ teamId }: { teamId: string }) {
  const offered = useReservedOffer()
  const archived = useReservedArchived(teamId, offered).data

  if (!offered || !archived?.length) return null

  return (
    <section className="mt-6 space-y-2" aria-label={reservedText.archivedTitle()}>
      <h3 className="text-[13px] font-medium text-main">{reservedText.archivedTitle()}</h3>
      <p className="text-xs text-secondary">{reservedText.archivedHint()}</p>
      <ul className="divide-y divide-line-control">
        {archived.map((bot) => (
          <li key={bot.sessionId} className="flex items-center gap-2 py-2 text-[13px] text-main">
            <Lock aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            <span className="min-w-0 flex-1 truncate">{bot.title}</span>
            <span className="text-xs text-tertiary">{reservedText.badge()}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
