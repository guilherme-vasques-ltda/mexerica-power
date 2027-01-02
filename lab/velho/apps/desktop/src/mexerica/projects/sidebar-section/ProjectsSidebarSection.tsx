import { Plus } from 'lucide-react'

import { SidebarSectionHeading } from '../../../components/sidebar/SidebarSectionHeading'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { navigationFromAppPath } from '../../../lib/appRoutes'
import { CatalogStatus } from '../../projects-area/CatalogStatus'
import { ownsProjectBot, projectPlaceOf } from '../../projects-area/home/address'
import { useNativeTasks } from '../../projects-area/useAreaData'
import { openProjectConversation, openProjectPage, openProjectWork } from '../project-page'
import { useProjectBotEnabled, useProjectCatalog, useProjectsAreaEnabled } from '../queries'

import { ProjectRow } from './ProjectRow'
import { ProjectWorkList } from './ProjectWorkList'
import { projectSignal } from './works'

import type { Section } from '../../../components/sidebar/types'
import type { AreaTask } from '../../projects-area/model'

export type ProjectsSidebarSectionProps = {
  teamId: string
  currentHref?: string | null
  onSelect: (key: string) => void
  isGroupCollapsed: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => boolean
  toggleGroup: (section: Pick<Section, 'title' | 'defaultCollapsed'>) => void
}

const SECTION: Section = { title: 'Projects', items: [] }
const projectFold = (projectId: string) => ({
  title: `projects-sidebar:${projectId}`,
  defaultCollapsed: true,
})

/** Projects at the top of Conversations, only where the server has the Projects area. */
export function ProjectsSidebarSection(props: ProjectsSidebarSectionProps) {
  const enabled = useProjectsAreaEnabled(props.teamId)

  return enabled ? <ProjectsList {...props} /> : null
}

function ProjectsList({
  teamId,
  currentHref,
  onSelect,
  isGroupCollapsed,
  toggleGroup,
}: ProjectsSidebarSectionProps) {
  const catalog = useProjectCatalog(teamId)
  const native = useNativeTasks(teamId)
  const hasBot = useProjectBotEnabled(teamId)
  const userId = useCurrentUser()?.id
  const collapsed = isGroupCollapsed(SECTION)
  const nav = currentHref ? navigationFromAppPath(currentHref) : null
  const filter = nav?.active === 'team.projects' ? nav.filter : undefined
  const activeProjectId = filter && filter !== 'settings' ? filter.split('/')[0] : undefined
  const place = filter ? projectPlaceOf(filter) : undefined
  const activeWorkId = activeProjectId && place?.screen === 'work' ? place.sessionId : undefined
  const status = catalog.loading || catalog.failed

  return (
    <div className="mb-4">
      <div className="flex items-center">
        <SidebarSectionHeading
          section={SECTION}
          collapsed={collapsed}
          toggle={() => toggleGroup(SECTION)}
        />
        <button
          type="button"
          title={t('New project')}
          aria-label={t('New project')}
          onClick={() => openProjectPage(teamId)}
          className="me-1 flex size-7 shrink-0 items-center justify-center rounded-lg text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <Plus className="size-4" strokeWidth={1.8} aria-hidden />
        </button>
      </div>
      <div className="t-collapse" data-open={collapsed ? 'false' : 'true'}>
        <div className="t-collapse-inner">
          {status ? (
            <div className="px-2 py-1">
              <CatalogStatus catalog={catalog} />
            </div>
          ) : catalog.projects.length === 0 ? (
            <p className="px-2 py-1 text-[12px] text-tertiary">{t('No projects yet.')}</p>
          ) : (
            <div className="space-y-0.5 pt-0.5">
              {catalog.projects.map((project) => {
                const tasks = native.byProject.get(project.id) ?? []
                const fold = projectFold(project.id)
                const open = !isGroupCollapsed(fold)
                const active = activeProjectId === project.id
                const opensOnChat = ownsProjectBot(project, userId, hasBot)
                const openProject = () => openProjectConversation(teamId, project.id)
                const seeAll = opensOnChat ? () => openProjectWork(teamId, project.id) : openProject
                const openWork = (task: AreaTask) => {
                  if (opensOnChat && task.sessionId)
                    openProjectWork(teamId, project.id, task.sessionId)
                  else if (task.sessionId) onSelect(`agent-session:${task.sessionId}`)
                  else openProject()
                }

                return (
                  <div key={project.id}>
                    <ProjectRow
                      project={project}
                      signal={projectSignal(tasks)}
                      active={active}
                      open={open}
                      onOpen={openProject}
                      onToggle={() => toggleGroup(fold)}
                    />
                    {open && (
                      <ProjectWorkList
                        project={project}
                        tasks={tasks}
                        activeSessionId={active ? activeWorkId : undefined}
                        onOpenWork={openWork}
                        onSeeAll={seeAll}
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
