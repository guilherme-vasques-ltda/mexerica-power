import { Loader2 } from 'lucide-react'

import { t } from '../../i18n'
import { size } from '../files/labels'

import type { BotDeletion } from '../../../shared/mexerica/bot-deletion'

function outcome(deletion: BotDeletion): string | undefined {
  if (deletion.state === 'done')
    return deletion.freed.files > 0
      ? t('{size} freed', { size: size(deletion.freed.bytes) })
      : undefined
  if (deletion.waiting === 'computer') return t('Waiting for your computer to turn on.')

  return deletion.waiting && t('Something didn’t answer. Trying again.')
}

/** How each confirmed deletion is going. The space freed is told only once it is over. */
export function BotDeletions({ deletions }: { deletions: BotDeletion[] }) {
  return (
    <ul
      role="status"
      aria-label={t('Deleted Bots')}
      className="mb-4 space-y-2 px-3 py-2 text-[13px]"
    >
      {deletions.map((deletion) => (
        <li key={deletion.id}>
          <div className="flex items-center gap-1.5 text-main">
            {deletion.state === 'running' && !deletion.waiting && (
              <Loader2 aria-hidden className="h-3.5 w-3.5 shrink-0 animate-spin" />
            )}
            <span className="min-w-0 truncate">
              {deletion.state === 'done'
                ? t('{name} was deleted', { name: deletion.name })
                : t('Deleting {name}…', { name: deletion.name })}
            </span>
          </div>
          {outcome(deletion) && <div className="text-secondary">{outcome(deletion)}</div>}
        </li>
      ))}
    </ul>
  )
}
