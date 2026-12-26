import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { projectChoices } from './names'
import { OpenTasks } from './OpenTasks'
import { useSetTodoistProjects, useTodoistProjects } from './use-todoist'

import type { TodoistAccount } from '../../../shared/mexerica/todoist'
import type { OwnBot } from '../connector-accounts/types'

/** The projects any allowed Bot may reach; none until the person chooses. */
export function TodoistProjects({
  teamId,
  account,
  readers,
}: {
  teamId: string
  account: TodoistAccount
  readers: OwnBot[]
}) {
  const active = account.status === 'active'
  const projects = useTodoistProjects(teamId, 'bots', active)
  const choices = projectChoices(projects.data ?? [])
  const save = useSetTodoistProjects(teamId)
  const { allProjects, projectIds } = account
  const all = t('All projects, including new ones')

  return (
    <div className="space-y-2">
      <h4 className="text-[12.5px] font-medium text-main">{t('Projects your Bots can use')}</h4>
      <div className="flex items-center justify-between gap-3 text-[13px] text-main">
        <span>{all}</span>
        <Switch
          checked={allProjects}
          disabled={!active}
          label={all}
          // Kept enabled while it saves, so the keyboard stays on it.
          onChange={(on) => {
            if (!save.isPending) save.mutate({ allProjects: on, projectIds })
          }}
        />
      </div>
      {!allProjects && projectIds.length === 0 && (
        <p className="text-[12px] text-secondary">
          {t('Choose at least one project, or your Bots will see no tasks.')}
        </p>
      )}
      {active && projects.isError && (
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
      {active && projects.isLoading && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {active && !allProjects && projects.isSuccess && (
        <ul className="max-h-56 space-y-0.5 overflow-y-auto scrollbar-thin">
          {choices.map(({ value: id, label }) => (
            <li key={id}>
              <label className="flex cursor-pointer items-center gap-2.5 py-1 text-[13px] text-main">
                <Checkbox
                  checked={projectIds.includes(id)}
                  disabled={save.isPending}
                  onCheckedChange={(on) =>
                    save.mutate({
                      allProjects: false,
                      projectIds: on
                        ? [...projectIds, id]
                        : projectIds.filter((other) => other !== id),
                    })
                  }
                />
                <span className="min-w-0 truncate">{label}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {active && projects.isSuccess && (
        <OpenTasks
          key={JSON.stringify([teamId, account.email])}
          teamId={teamId}
          bots={readers}
          account={account}
          projects={choices}
          saving={save.isPending}
        />
      )}
    </div>
  )
}
