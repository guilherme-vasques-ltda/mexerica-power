import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { openInText } from './copy'
import { useInboxContext } from './queries'
import { Reply } from './Reply'

import type { InboxItem } from '../../../shared/mexerica/personal-inbox'

/** What is read when a row opens, and the way to the item at its source. */
export function ItemDetail({ teamId, item }: { teamId: string; item: InboxItem }) {
  const context = useInboxContext(teamId, item)
  // What was read stays on screen while a newer read is on its way or did not go through.
  const [kept, setKept] = useState(context.data)

  if (context.data && context.data !== kept) setKept(context.data)
  const data = context.data ?? kept

  return (
    <div className="space-y-2 pb-3 ps-11 pe-4 text-[13px] selectable">
      {context.isError ? (
        <div role="status" className="flex flex-wrap items-center gap-2 text-secondary">
          {t('Could not load the items')}
          <Button size="xs" variant="secondary" onClick={() => void context.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        !data && (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        )
      )}
      {data && (
        <>
          <ul className="space-y-2">
            {data.entries.map((entry) => (
              <li key={entry.id}>
                <span className="text-tertiary">
                  {entry.person ? `${entry.person} · ` : ''}
                  {relativeTimeFromNow(entry.at)}
                </span>
                <p className="whitespace-pre-wrap break-words text-main">{entry.text}</p>
              </li>
            ))}
          </ul>
          {data.partial && (
            <p className="text-tertiary">{t('There is more in the conversation.')}</p>
          )}
          {data.reply && <Reply teamId={teamId} item={item} target={data.reply} />}
        </>
      )}
      <Button
        size="xs"
        variant="secondary"
        onClick={() => window.open(item.url, '_blank', 'noopener,noreferrer')}
      >
        <ExternalLink aria-hidden className="size-3.5" />
        {openInText(item.source)}
      </Button>
    </div>
  )
}
