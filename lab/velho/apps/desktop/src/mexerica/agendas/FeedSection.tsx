import { useState } from 'react'

import { FEED_NAME_MAX, isFeedUrl } from '../../../shared/mexerica/google-calendar'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { feedErrorText, feedStatusText } from './copy'
import { NameDialog } from './NameDialog'
import { useAddFeed, useRemoveFeed, useRenameFeed } from './use-agendas'

import type { GoogleCalendarFeed } from '../../../shared/mexerica/google-calendar'

function AddFeed({ teamId }: { teamId: string }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const add = useAddFeed(teamId)

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (add.isPending || !name.trim() || !url.trim()) return
        if (!isFeedUrl(url)) {
          toast.error(t('Could not add the calendar link'), feedErrorText('invalid'))

          return
        }
        add.mutate(
          { name: name.trim(), url: url.trim() },
          {
            onSuccess: () => {
              setName('')
              setUrl('')
            },
          },
        )
      }}
    >
      <label className="min-w-40 flex-1 text-[12px] text-secondary">
        <span className="mb-1 block">{t('Calendar link')}</span>
        <InputGroup>
          <InputGroupInput
            value={url}
            placeholder="https://… / webcal://…"
            onChange={(event) => setUrl(event.target.value)}
          />
        </InputGroup>
      </label>
      <label className="w-40 text-[12px] text-secondary">
        <span className="mb-1 block">{t('Name')}</span>
        <InputGroup>
          <InputGroupInput
            value={name}
            maxLength={FEED_NAME_MAX}
            placeholder={t('Holidays')}
            onChange={(event) => setName(event.target.value)}
          />
        </InputGroup>
      </label>
      <Button type="submit" size="sm" disabled={add.isPending || !name.trim() || !url.trim()}>
        {t('Add')}
      </Button>
    </form>
  )
}

function FeedRow({ teamId, feed }: { teamId: string; feed: GoogleCalendarFeed }) {
  const [naming, setNaming] = useState(false)
  const [removing, setRemoving] = useState(false)
  const rename = useRenameFeed(teamId)
  const remove = useRemoveFeed(teamId)

  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl border border-line-subtle px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-main">{feed.name}</p>
        <p className="truncate text-[12px] text-tertiary">
          {feed.urlHint}
          <span className={feed.status === 'error' ? 'ml-2 text-status-warning' : 'ml-2'}>
            {feedStatusText(feed.status)}
          </span>
        </p>
      </div>
      <Button type="button" size="sm" variant="secondary" onClick={() => setNaming(true)}>
        {t('Rename')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={remove.isPending}
        onClick={() => setRemoving(true)}
      >
        {t('Remove')}
      </Button>
      {naming && (
        <NameDialog
          title={t('Rename calendar link')}
          label={t('Name')}
          initial={feed.name}
          maxLength={FEED_NAME_MAX}
          busy={rename.isPending}
          onClose={() => setNaming(false)}
          onSave={(name) =>
            rename.mutate({ id: feed.id, name }, { onSuccess: () => setNaming(false) })
          }
        />
      )}
      <AppAlertDialog
        open={removing}
        destructive
        title={t('Remove {name}?', { name: feed.name })}
        description={t('Its events stop showing in the app and to your Bots.')}
        confirmLabel={t('Remove')}
        onConfirm={() => remove.mutate(feed.id)}
        onClose={() => setRemoving(false)}
      />
    </li>
  )
}

/** Read-only calendars by link (.ics): add one, rename it, remove it. The full link never shows. */
export function FeedSection({ teamId, feeds }: { teamId: string; feeds: GoogleCalendarFeed[] }) {
  return (
    <section className="space-y-2.5">
      <div>
        <h3 className="text-[13.5px] font-semibold text-main">{t('Calendars by link')}</h3>
        <p className="text-[12px] text-secondary">
          {t('Paste a public calendar link (.ics). It is read only: nothing is changed there.')}
        </p>
      </div>
      <AddFeed teamId={teamId} />
      {feeds.length > 0 && (
        <ul className="space-y-1.5">
          {feeds.map((feed) => (
            <FeedRow key={feed.id} teamId={teamId} feed={feed} />
          ))}
        </ul>
      )}
    </section>
  )
}
