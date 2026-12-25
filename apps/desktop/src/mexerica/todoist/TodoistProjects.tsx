import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { projectName } from './names'
import { useSetTodoistProjects, useTodoistProjects } from './use-todoist'

import type { TodoistAccount } from '../../../shared/mexerica/todoist'

/** The projects any allowed Bot may reach; none until the person chooses. */
export function TodoistProjects({ teamId, account }: { teamId: string; account: TodoistAccount }) {
  const active = account.status === 'active'
  const projects = useTodoistProjects(teamId, 'bots', active)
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
      {!allProjects && projects.isError && (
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
      {!allProjects && projects.isLoading && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {!allProjects && projects.data && (
        <ul className="max-h-56 space-y-0.5 overflow-y-auto scrollbar-thin">
          {projects.data.map((project) => (
            <li key={project.id}>
              <label className="flex cursor-pointer items-center gap-2.5 py-1 text-[13px] text-main">
                <Checkbox
                  checked={projectIds.includes(project.id)}
                  disabled={save.isPending}
                  onCheckedChange={(on) =>
                    save.mutate({
                      allProjects: false,
                      projectIds: on
                        ? [...projectIds, project.id]
                        : projectIds.filter((id) => id !== project.id),
                    })
                  }
                />
                <span className="min-w-0 truncate">{projectName(project)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
