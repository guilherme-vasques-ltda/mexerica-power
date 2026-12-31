import { ExternalLink } from 'lucide-react'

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

  return (
    <div className="space-y-2 pb-3 ps-11 pe-4 text-[13px] selectable">
      {context.isPending ? (
        <p role="status" className="text-secondary">
          {t('Loading…')}
        </p>
      ) : context.isError ? (
        <div role="status" className="flex flex-wrap items-center gap-2 text-secondary">
          {t('Could not load the items')}
          <Button size="xs" variant="secondary" onClick={() => void context.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : (
        <>
          <ul className="space-y-2">
            {context.data.entries.map((entry) => (
              <li key={entry.id}>
                <span className="text-tertiary">
                  {entry.person ? `${entry.person} · ` : ''}
                  {relativeTimeFromNow(entry.at)}
                </span>
                <p className="whitespace-pre-wrap break-words text-main">{entry.text}</p>
              </li>
            ))}
          </ul>
          {context.data.partial && (
            <p className="text-tertiary">{t('There is more in the conversation.')}</p>
          )}
          {context.data.reply && <Reply teamId={teamId} item={item} target={context.data.reply} />}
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
