import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { INBOX } from '../personal-tasks/contract'

import { todoistErrorText } from './copy'
import { HeldTasks } from './HeldTasks'
import { listName, projectName } from './names'
import { useTodoistProjects, useTodoistSync } from './use-todoist'

import type { TodoistPreview, TodoistState } from '../../../shared/mexerica/todoist'

function Copies({ label, copies }: { label: string; copies: TodoistPreview['toTodoist'] }) {
  const more = copies.count - copies.titles.length

  return (
    <div>
      <p className="text-main">{label}</p>
      {copies.titles.length > 0 && (
        <ul className="list-disc ps-5 text-[12.5px]">
          {copies.titles.map((title, at) => (
            <li key={`${String(at)}-${title}`} className="break-words">
              {title}
            </li>
          ))}
          {more > 0 && <li>{t('and {n} more', { n: more })}</li>}
        </ul>
      )}
    </div>
  )
}

/** What turning the sync on would do, before anything is written. */
function Preview({ preview }: { preview: TodoistPreview }) {
  return (
    <div className="plugin-notice space-y-2" role="status">
      <p className="font-medium text-main">{t('What happens when you turn it on')}</p>
      <Copies
        label={t('Copied to My tasks: {n}', { n: preview.toMexerica.count })}
        copies={preview.toMexerica}
      />
      <Copies
        label={t('Copied to Todoist: {n}', { n: preview.toTodoist.count })}
        copies={preview.toTodoist}
      />
      {preview.joined > 0 && (
        <p>{t('Same title on both sides, kept as one: {n}', { n: preview.joined })}</p>
      )}
      {preview.differing > 0 && (
        <p>
          {t('Different on each side: {n}. You choose which version stays.', {
            n: preview.differing,
          })}
        </p>
      )}
      {preview.project.shared && (
        <p className="text-warning">
          {t('This project is shared: other people will see the tasks copied to it.')}
        </p>
      )}
      <HeldTasks held={preview.held} />
      {!preview.fits && <p className="text-warning">{todoistErrorText('full')}</p>}
    </div>
  )
}

/** Choosing the project and the list, seeing what would change, and only then turning it on. */
export function SyncSetup({ teamId, state }: { teamId: string; state: TodoistState }) {
  const { lists } = state.sync
  const projects = useTodoistProjects(teamId, 'sync', true)
  const sync = useTodoistSync(teamId)
  const [projectId, setProjectId] = useState('')
  const [listId, setListId] = useState<string>(INBOX)
  const busy = sync.preview.isPending || sync.start.isPending
  const preview = sync.preview.data
  const choose = (change: () => void) => {
    change()
    sync.preview.reset()
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-[12.5px] text-secondary">{t('Todoist project')}</p>
          <AppSelect
            ariaLabel={t('Todoist project')}
            value={projectId}
            disabled={busy || !projects.data}
            placeholder={projects.isLoading ? t('Loading…') : t('Choose a project')}
            onValueChange={(value) => choose(() => setProjectId(value))}
            options={(projects.data ?? []).map((project) => ({
              value: project.id,
              label: projectName(project),
            }))}
            className="w-full"
            triggerClassName="w-full"
          />
        </div>
        <div className="space-y-1">
          <p className="text-[12.5px] text-secondary">{t('List in My tasks')}</p>
          <AppSelect
            ariaLabel={t('List in My tasks')}
            value={listId}
            disabled={busy}
            onValueChange={(value) => choose(() => setListId(value))}
            options={[
              { value: INBOX, label: listName([], INBOX) },
              ...lists.map((list) => ({ value: list.id, label: list.name })),
            ]}
            className="w-full"
            triggerClassName="w-full"
          />
        </div>
      </div>
      {projects.isError && (
        <div className="flex items-center gap-2 text-[12.5px] text-secondary" role="status">
          {t('Could not load the projects.')}
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => void projects.refetch()}
          >
            {t('Try again')}
          </Button>
        </div>
      )}
      {preview && <Preview preview={preview} />}
      <p className="text-[12px] text-tertiary">
        {t('Repeating tasks, subtasks and appointments stay out of the sync.')}{' '}
        {t('Completing a task here also completes its subtasks in Todoist.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {preview && (
          <Button
            type="button"
            size="sm"
            disabled={busy || !preview.fits}
            onClick={() =>
              sync.start.mutate(
                { projectId, listId, token: preview.token },
                // What was shown may no longer be true: it has to be seen again.
                { onError: () => sync.preview.reset() },
              )
            }
          >
            {t('Turn on sync')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={preview ? 'secondary' : 'primary'}
          disabled={busy || projectId === ''}
          onClick={() => sync.preview.mutate({ projectId, listId })}
        >
          {sync.preview.isPending ? t('Loading…') : t('See what changes')}
        </Button>
      </div>
    </div>
  )
}
