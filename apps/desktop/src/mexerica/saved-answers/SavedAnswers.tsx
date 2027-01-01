// "Saved answers" in Memories and instructions: list, search, filter, change and delete.
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'
import { useServerProjects } from '../projects/queries'

import { ChangeAnswerDialog } from './ChangeAnswerDialog'
import { useSavedAnswerList, useSavedAnswersOffered, useSavedAnswerWrite } from './queries'
import { SavedAnswerRow } from './SavedAnswerRow'
import { answerText } from './value'

import type { SavedAnswer, SavedAnswerList } from '../../../shared/mexerica/saved-answers'

const Loading = () => (
  <div aria-busy="true" aria-label={t('Loading…')} className="space-y-3">
    {[0, 1, 2].map((row) => (
      <div
        key={row}
        className="h-14 animate-pulse rounded-lg bg-surface-muted motion-reduce:animate-none"
      />
    ))}
  </div>
)

export function SavedAnswers({ teamId }: { teamId: string }) {
  const offered = useSavedAnswersOffered(teamId)
  const list = useSavedAnswerList(teamId, offered.data === true)

  // An older server or the switch off: nothing here.
  if (offered.data === false) return null
  const failed = (offered.isError && !offered.data) || (list.isError && !list.data)

  return (
    <div className="mx-auto max-w-[720px]">
      <h2 className="text-[18px] font-semibold">{t('Saved answers')}</h2>
      <p className="mb-3 text-secondary">
        {t(
          'Agents check this list before asking. With more than one answer, the Agent’s wins, then the project’s, then the team’s.',
        )}
      </p>
      <Body
        teamId={teamId}
        data={list.data}
        failed={failed}
        onRetry={() => void (offered.data ? list : offered).refetch()}
      />
    </div>
  )
}

function Body({
  teamId,
  data,
  failed,
  onRetry,
}: {
  teamId: string
  data: SavedAnswerList | undefined
  failed: boolean
  onRetry: () => void
}) {
  if (failed) return <LoadFailed message={t('Could not load saved answers.')} onRetry={onRetry} />
  if (!data) return <Loading />

  return <List teamId={teamId} items={data.items} paused={data.paused} />
}

function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-12 text-center text-secondary">
      <b className="mb-1 block text-[15px] font-semibold text-main">{title}</b>
      {children}
    </div>
  )
}

function List({
  teamId,
  items,
  paused,
}: {
  teamId: string
  items: SavedAnswer[]
  paused: boolean
}) {
  const userId = useCurrentUser()?.id ?? ''
  const projects = useServerProjects(teamId)
  const [find, setFind] = useState('')
  const [scope, setScope] = useState('all')
  const [editing, setEditing] = useState<SavedAnswer | null>(null)
  const [deleting, setDeleting] = useState<SavedAnswer | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const remove = useSavedAnswerWrite(teamId, async (row: SavedAnswer) => {
    try {
      await window.api.mexericaDeleteSavedAnswer(teamId, row.id)
    } catch (error) {
      // Already deleted elsewhere: what the person asked for is what there is.
      if (parseAtlasError(error).code !== 'not_found') throw error
    }
  })
  const needle = find.trim().toLocaleLowerCase()
  const rows = items.filter(
    (row) =>
      (scope === 'all' || row.scope === scope) &&
      `${row.question} ${row.body ?? ''} ${answerText(row.answer)}`
        .toLocaleLowerCase()
        .includes(needle),
  )
  const pausedLine = paused && (
    <p role="status" className="mb-3 rounded-lg bg-surface-sunken px-3 py-2">
      {t('Memory is paused, so saved answers aren’t used. You can still delete them.')}
    </p>
  )

  if (items.length === 0)
    return (
      <>
        {pausedLine}
        <Empty title={t('No saved answers')}>
          {t('When you answer an Agent, tick “Use this answer next time”.')}
        </Empty>
      </>
    )

  return (
    <>
      {pausedLine}
      <div className="mb-1.5 flex gap-2">
        <input
          ref={search}
          type="search"
          value={find}
          onChange={(event) => setFind(event.target.value)}
          aria-label={t('Search answers')}
          placeholder={t('Search answers')}
          className="h-8 min-w-0 flex-1 rounded-lg border border-line-control bg-surface-sheet px-2.5 text-main outline-none placeholder:text-tertiary focus-visible:ring-1 focus-visible:ring-line-focus"
        />
        <AppSelect
          size="sm"
          ariaLabel={t('Where it applies')}
          value={scope}
          onValueChange={setScope}
          options={[
            { value: 'all', label: t('All|answers') },
            { value: 'agent', label: t('Agent') },
            { value: 'project', label: t('Project') },
            { value: 'team', label: t('Team') },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <Empty title={t('Nothing found')}>
          {t('No answer matches this filter.')}
          <div className="mt-3.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFind('')
                setScope('all')
                search.current?.focus()
              }}
            >
              {t('Clear filter|saved answers')}
            </Button>
          </div>
        </Empty>
      ) : (
        <ul>
          {rows.map((row) => (
            <SavedAnswerRow
              key={row.id}
              row={row}
              userId={userId}
              project={projects.find((item) => item.id === row.projectId)?.name}
              paused={paused}
              onChange={() => setEditing(row)}
              onDelete={() => setDeleting(row)}
            />
          ))}
        </ul>
      )}
      {editing && (
        <ChangeAnswerDialog teamId={teamId} row={editing} onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <AppAlertDialog
          open
          destructive
          icon={null}
          title={t('Delete this answer?')}
          description={
            <p dir="auto" className="break-words">
              {deleting.scope === 'agent' && deleting.agentName
                ? t('“{answer}” stops applying. {name} asks again: {question}', {
                    answer: answerText(deleting.answer),
                    name: deleting.agentName,
                    question: deleting.question,
                  })
                : t('“{answer}” stops applying. The Agents ask again: {question}', {
                    answer: answerText(deleting.answer),
                    question: deleting.question,
                  })}
            </p>
          }
          confirmLabel={t('Delete answer')}
          onConfirm={async () => {
            await remove.mutateAsync(deleting)
            toast.success(t('Answer deleted.'))
            // The row, and the button that opened this, are gone.
            setTimeout(() => search.current?.focus(), 200)
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  )
}
