// The project's Trabalhos beside its Bot's chat, each with what it started under it.
import { ArrowLeft, SlidersHorizontal, X } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { CloudWorkStatus } from '../../computers/CloudWorkStatus'
import { PanelTabs } from '../../project-issues/panel/PanelTabs'
import { ProjectGomo } from '../../projects/sidebar-section/ProjectGomo'
import { WorkList } from '../../work-tree/WorkList'

import type { ServerProject } from '../../projects/contract'
import type { WorkListHandle } from '../../work-tree/WorkList'
import type { ProjectWork } from './projectWork'
import type { Ref } from 'react'

export function WorkPanel({
  teamId,
  userId,
  project,
  nodes,
  settled,
  openId,
  covered,
  onOpenIssues,
  onOpenTask,
  listRef,
  settingsRef,
  onOpen,
  onSettings,
  onBack,
  onClose,
}: {
  teamId: string
  userId: string
  project: ServerProject
  nodes: ProjectWork[]
  settled: boolean
  /** The Trabalho whose chat is open beside the list. */
  openId?: string
  covered: boolean
  onOpenIssues: (issueId?: string) => void
  onOpenTask: (sessionId: string) => void
  listRef: Ref<WorkListHandle>
  settingsRef: Ref<HTMLButtonElement>
  onOpen: (id: string) => void
  onSettings: () => void
  /** In a narrow window the panel is a screen, and this leads back to the chat. */
  onBack: () => void
  onClose: () => void
}) {
  return (
    <PanelTabs
      teamId={teamId}
      userId={userId}
      projectId={project.id}
      covered={covered}
      onOpenIssues={onOpenIssues}
      onOpenTask={onOpenTask}
      bar={(title) => (
        <header className="project-home-bar">
          <IconButton
            label={t('Back')}
            className="project-home-narrow"
            icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
            onClick={onBack}
          />
          {title}
          <IconButton
            ref={settingsRef}
            label={t('Project settings')}
            icon={<SlidersHorizontal aria-hidden />}
            onClick={onSettings}
          />
          <IconButton
            label={t('Close panel')}
            className="project-home-wide"
            icon={<X aria-hidden />}
            onClick={onClose}
          />
        </header>
      )}
    >
      {!covered && <CloudWorkStatus teamId={teamId} projectId={project.id} onOpen={onOpenTask} />}
      {nodes.length > 0 ? (
        <WorkList
          nodes={nodes}
          label={t('Tasks')}
          scope={{ userId, teamId, workId: `project:${project.id}` }}
          settled={settled}
          selectedId={openId}
          onOpen={onOpen}
          handle={listRef}
        />
      ) : (
        <div className="project-home-empty">
          <ProjectGomo projectId={project.id} className="mx-auto size-12" />
          <h3>{t('No tasks yet')}</h3>
          <p>{t('Ask the Bot in the chat, and its work shows here.')}</p>
        </div>
      )}
    </PanelTabs>
  )
}
