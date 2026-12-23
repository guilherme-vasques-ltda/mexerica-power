import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { sourceName, sourceStateLabel } from './brief-model'
import { BriefNotice } from './BriefNotice'
import { BriefSettings } from './BriefSettings'
import { BRIEF_SOURCES } from './contract'
import { DirectorBriefCard } from './director/DirectorBriefCard'
import { useBrief } from './useBrief'

import type { BriefChange, BriefScope } from './brief-model'
import type { Brief, BriefItem } from './contract'

type Write = { pending: boolean; mutate: (change: BriefChange) => void }

function BriefHeader({
  data,
  count,
  write,
  settings,
  onSettings,
}: {
  data: Brief | undefined
  count: number
  write: Write
  settings: boolean
  onSettings: () => void
}) {
  return (
    <div className="flex items-center gap-2">
      <h2
        id="berga-brief-title"
        className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary"
      >
        {t('For you')}
        {count > 0 && (
          <span className="ml-1.5 font-medium tabular-nums text-secondary">{count}</span>
        )}
      </h2>
      {data && (
        <>
          <span className="text-[12px] text-secondary">{t('Focus')}</span>
          <Switch
            checked={data.preferences.focus}
            disabled={write.pending}
            label={t('Focus')}
            onChange={(focus) => write.mutate({ kind: 'prefs', prefs: { focus } })}
          />
          <Button
            size="xs"
            variant="ghost"
            aria-expanded={settings}
            aria-controls="berga-attention-settings"
            onClick={onSettings}
          >
            {settings ? (
              <ChevronDown aria-hidden className="size-3" />
            ) : (
              <ChevronRight aria-hidden className="size-3" />
            )}
            {t('Notice settings')}
          </Button>
        </>
      )}
    </div>
  )
}

function BriefStatus({ data }: { data: Brief }) {
  return (
    <>
      <ul aria-label={t('Sources')} className="flex flex-wrap gap-1">
        {BRIEF_SOURCES.map((source) => (
          <li
            key={source}
            className={clsx(
              'rounded px-1.5 py-0.5 text-[11px]',
              data.sources[source] === 'watching'
                ? 'bg-status-success/10 text-primary'
                : 'bg-surface-sunken text-secondary',
            )}
          >
            {sourceName(source)} · {sourceStateLabel(data.sources[source])}
          </li>
        ))}
      </ul>
      {data.quiet && (
        <p className="text-[12px] text-secondary">{t('Quiet hours now: notices wait.')}</p>
      )}
      {data.cadence.everyDays > 1 && (
        <p className="text-[12px] text-secondary">
          {t('Daily summary every {n} days while the last ones go unread.', {
            n: data.cadence.everyDays,
          })}
        </p>
      )}
    </>
  )
}

function BriefItems({
  data,
  items,
  write,
  onOpenSession,
}: {
  data: Brief
  items: BriefItem[]
  write: Write
  onOpenSession: (sessionId: string) => void
}) {
  if (!items.length)
    return <p className="text-[12.5px] text-secondary">{t('Nothing new for you.')}</p>

  function openerOf(item: BriefItem) {
    const { sessionId } = item

    if (!sessionId) return

    return () => {
      write.mutate({ kind: 'opened', id: item.id })
      onOpenSession(sessionId)
    }
  }

  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) =>
        item.kind === 'director' && item.director ? (
          <DirectorBriefCard
            key={item.id}
            item={item}
            lines={item.director.lines}
            pending={write.pending}
            onOpenSession={(sessionId) => {
              write.mutate({ kind: 'opened', id: item.id })
              onOpenSession(sessionId)
            }}
            onDismiss={() => write.mutate({ kind: 'dismiss', id: item.id })}
          />
        ) : (
          <BriefNotice
            key={item.id}
            item={item}
            focus={data.preferences.focus}
            pending={write.pending}
            onOpen={openerOf(item)}
            onSeen={() => write.mutate({ kind: 'opened', id: item.id })}
            onAnswer={(answer) => write.mutate({ kind: 'answer', id: item.id, answer })}
            onDismiss={() => write.mutate({ kind: 'dismiss', id: item.id })}
          />
        ),
      )}
    </ul>
  )
}

/** The notices the daily summary will tell about, closed until asked for. */
function KeptItems(props: {
  data: Brief
  write: Write
  onOpenSession: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { later } = props.data

  if (!later.length) return null
  // It is already kept for later: what is left to say is the opposite.
  const items = later.map((item) => ({
    ...item,
    answers: item.answers?.filter((answer) => answer !== 'later'),
  }))

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="xs"
        variant="ghost"
        aria-expanded={open}
        aria-controls="berga-kept-notices"
        onClick={() => setOpen(!open)}
      >
        {open ? (
          <ChevronDown aria-hidden className="size-3" />
        ) : (
          <ChevronRight aria-hidden className="size-3" />
        )}
        {t('Kept for the daily summary')}
        <span className="tabular-nums text-secondary">{later.length}</span>
      </Button>
      {open && (
        <div id="berga-kept-notices" className="w-full">
          <BriefItems {...props} items={items} />
        </div>
      )}
    </div>
  )
}

/** The person's private notices beside the tower: what came up, the sources and attention settings. */
export function BriefPanel({
  teamId,
  userId,
  onOpenSession,
}: BriefScope & { onOpenSession: (sessionId: string) => void }) {
  const { brief, write } = useBrief({ teamId, userId }, true)
  const [settings, setSettings] = useState(false)
  const data = brief.data
  const writer: Write = { pending: write.isPending, mutate: write.mutate }

  return (
    <section aria-labelledby="berga-brief-title" className="flex flex-col gap-2">
      <BriefHeader
        data={data}
        count={data?.items.length ?? 0}
        write={writer}
        settings={settings}
        onSettings={() => setSettings(!settings)}
      />
      {brief.isPending && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {brief.isError && (
        <div className="flex items-center gap-2 text-[12.5px] text-secondary">
          {t('Could not load your notices.')}
          <Button size="xs" variant="secondary" onClick={() => void brief.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {data && <BriefStatus data={data} />}
      {data && settings && (
        <div id="berga-attention-settings">
          <BriefSettings
            brief={data}
            pending={write.isPending}
            onChange={(prefs) => write.mutate({ kind: 'prefs', prefs })}
            onUndoRule={(id) => write.mutate({ kind: 'undoRule', id })}
          />
        </div>
      )}
      {data && (
        <BriefItems data={data} items={data.items} write={writer} onOpenSession={onOpenSession} />
      )}
      {data && <KeptItems data={data} write={writer} onOpenSession={onOpenSession} />}
    </section>
  )
}

/** The band above the tower: only what may interrupt now, and nothing while held. */
export function UrgentNotices({
  teamId,
  userId,
  onOpenSession,
}: BriefScope & { onOpenSession: (sessionId: string) => void }) {
  const { brief, write } = useBrief({ teamId, userId })
  const urgent = (brief.data?.items ?? []).filter((item) => item.urgent)

  if (!urgent.length) return null

  function open(id: string, sessionId: string) {
    write.mutate({ kind: 'opened', id })
    onOpenSession(sessionId)
  }

  return (
    <section
      aria-label={t('Needs you now')}
      className="mx-4 mb-2 rounded-lg border border-status-attention/40 bg-status-attention/10 px-3 py-2 @[40rem]:mx-5"
    >
      <h2 className="text-[12px] font-semibold text-primary">{t('Needs you now')}</h2>
      <ul className="mt-1 flex flex-col gap-1">
        {urgent.map(({ id, title, detail, sessionId }) => (
          <li key={id} className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="min-w-0 flex-1">
              <span className="font-medium text-primary">{title}</span>
              {detail && <span className="text-secondary"> · {detail}</span>}
            </span>
            {sessionId && (
              <Button size="xs" onClick={() => open(id, sessionId)}>
                {t('Open')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
