import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { useClockPresentation } from '../../clock-format/preference'

import { directorName } from './director-labels'
import { directorLogQuery, directorQuery } from './director-queries'
import { DirectorActivity } from './DirectorActivity'
import { DirectorAdvancedActions } from './DirectorAdvancedActions'
import { DirectorBasics, DirectorPower } from './DirectorBasics'
import { DirectorLessons } from './DirectorLessons'
import { DirectorSettings } from './DirectorSettings'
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
  useClockPresentation()
  const view = useQuery(directorQuery(teamId, userId), queryClient)
  const log = useQuery(directorLogQuery(teamId, userId), queryClient)
  const writes = useDirectorWrites(teamId, userId, view.data)
  const [advanced, setAdvanced] = useState(false)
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
    <div className="@container flex flex-col gap-5 px-6 pb-5">
      <DirectorPower
        view={data}
        busy={writes.busy}
        onMode={(mode) => save({ mode })}
        restoreMode={writes.restoreMode}
      />
      <DirectorBasics teamId={teamId} view={data} entries={log.data} writes={writes} />
      <div className="-mt-2">
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={advanced}
          aria-controls="director-advanced"
          onClick={() => {
            setAdvanced(!advanced)
            setLessons(false)
          }}
        >
          <ChevronDown aria-hidden className={advanced ? 'size-4 rotate-180' : 'size-4'} />
          {t('Advanced settings')}
        </Button>
        <div id="director-advanced" hidden={!advanced}>
          {advanced && (
            <div className="mt-3 flex flex-col gap-5">
              {lessons ? (
                <DirectorLessons
                  teamId={teamId}
                  userId={userId}
                  tasks={loggedTasks(log.data)}
                  onBack={() => setLessons(false)}
                />
              ) : (
                <>
                  <DirectorAdvancedActions
                    view={data}
                    writes={writes}
                    lessonsSupported={lessonsSupported}
                    onLessons={() => setLessons(true)}
                  />
                  <div className="grid min-w-0 gap-5 @2xl:grid-cols-2">
                    <DirectorSettings
                      teamId={teamId}
                      userId={userId}
                      view={data}
                      busy={writes.busy}
                      onSave={save}
                    />
                    <DirectorTexts view={data} busy={writes.busy} onSave={save} />
                  </div>
                  <DirectorActivity
                    entries={log.data}
                    isPending={log.isPending}
                    isError={log.isError}
                    onRetry={() => void log.refetch()}
                    onOpenSession={onOpenSession}
                  />
                </>
              )}
            </div>
          )}
        </div>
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
      headerInset="wide"
      width={760}
      focusFirstControl={false}
    >
      {open && <DirectorBody {...props} />}
    </Modal>
  )
}
