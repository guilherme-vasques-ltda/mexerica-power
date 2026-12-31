import { t } from '../../../i18n'

import { ProjectWorkRow } from './ProjectWorkRow'
import { LIVE_WORKS_LIMIT, liveWorks } from './works'

import type { AreaTask } from '../../projects-area/model'
import type { ServerProject } from '../contract'

/** What a project has going on, under its row: up to four Trabalhos and the way to all of them. */
export function ProjectWorkList({
  project,
  tasks,
  activeSessionId,
  onOpenWork,
  onOpenProject,
}: {
  project: ServerProject
  tasks: readonly AreaTask[]
  activeSessionId?: string
  onOpenWork: (task: AreaTask) => void
  onOpenProject: () => void
}) {
  const live = liveWorks(tasks)

  return (
    <div
      role="group"
      aria-label={t('Tasks by {name}', { name: project.name })}
      className="pt-0.5 pb-1.5 ps-[25px]"
    >
      {live.slice(0, LIVE_WORKS_LIMIT).map((task) => (
        <ProjectWorkRow
          key={task.ref}
          task={task}
          active={Boolean(task.sessionId && task.sessionId === activeSessionId)}
          onOpen={onOpenWork}
        />
      ))}
      {live.length === 0 && (
        <p className="px-2 py-1 text-[12px] text-secondary">{t('Nothing running now.')}</p>
      )}
      {live.length > 0 && (
        <button
          type="button"
          onClick={onOpenProject}
          className="flex min-h-[30px] w-full items-center rounded-lg ps-[23px] pe-2 text-start text-[13px] font-semibold text-link outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {t('See all ({n})', { n: live.length })}
        </button>
      )}
    </div>
  )
}
