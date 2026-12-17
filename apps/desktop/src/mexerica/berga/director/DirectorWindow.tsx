import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { directorName } from './director-labels'
import { directorLogQuery, directorQuery } from './director-queries'
import { DirectorActivity } from './DirectorActivity'
import { DirectorLessons } from './DirectorLessons'
import { DirectorSettings } from './DirectorSettings'
import { DirectorSidebar } from './DirectorSidebar'
import { DirectorTexts } from './DirectorTexts'
import { useDirectorWrites } from './useDirectorWrites'

import type { DirectorLogEntry } from './director-types'

type Props = {
  teamId: string
  userId: string
  lessonsSupported: boolean
  onOpenSession: (sessionId: string) => void
}

/** The Tasks the log names, for a lesson about one of them. */
function loggedTasks(entries: DirectorLogEntry[] | undefined) {
  const seen = new Map<string, string>()

  for (const entry of entries ?? [])
    for (const item of entry.items)
      if (item.sessionId && !seen.has(item.sessionId)) seen.set(item.sessionId, item.title)

  return [...seen].map(([sessionId, title]) => ({ sessionId, title }))
}

/** The Director mode's settings and activity, read and saved per person and team. */
export function DirectorBody({ teamId, userId, lessonsSupported, onOpenSession }: Props) {
  const view = useQuery(directorQuery(teamId, userId), queryClient)
  const log = useQuery(directorLogQuery(teamId, userId), queryClient)
  const writes = useDirectorWrites(teamId, userId, view.data)
  const [lessons, setLessons] = useState(false)
  const data = view.data

  if (!data)
    return view.isError ? (
      <div className="flex items-center gap-2 text-[12.5px] text-secondary">
        {t('Could not load the Director settings.')}
        <Button size="xs" variant="secondary" onClick={() => void view.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    ) : (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  const save = (change: Parameters<typeof writes.save.mutate>[0]) => writes.save.mutate(change)

  return (
    <div className="@container px-5 pt-5 pb-5">
      <div className="flex flex-col gap-5 @[46rem]:flex-row">
        <DirectorSidebar
          view={data}
          writes={writes}
          now={view.dataUpdatedAt}
          lessonsSupported={lessonsSupported}
          onLessons={() => setLessons(true)}
        />
        {lessons ? (
          <DirectorLessons
            teamId={teamId}
            userId={userId}
            tasks={loggedTasks(log.data)}
            onBack={() => setLessons(false)}
          />
        ) : (
          <>
            <div className="flex min-w-0 flex-1 flex-col gap-5">
              <DirectorSettings
                teamId={teamId}
                userId={userId}
                view={data}
                busy={writes.busy}
                onSave={save}
              />
              <DirectorActivity
                entries={log.data}
                isPending={log.isPending}
                isError={log.isError}
                onRetry={() => void log.refetch()}
                onOpenSession={onOpenSession}
              />
            </div>
            <div className="w-full @[46rem]:w-72 @[46rem]:shrink-0">
              <DirectorTexts view={data} busy={writes.busy} onSave={save} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function DirectorWindow({
  open,
  onClose,
  ...props
}: Props & { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={directorName()}
      titleHidden
      width={1080}
      headerCompact
    >
      {open && <DirectorBody {...props} />}
    </Modal>
  )
}
