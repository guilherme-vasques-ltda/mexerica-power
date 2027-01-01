// The project's Trabalhos beside its Bot's chat, each with what it started under it.
import { ArrowLeft, SlidersHorizontal, X } from 'lucide-react'

import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { ProjectGomo } from '../../projects/sidebar-section/ProjectGomo'
import { WorkList } from '../../work-tree/WorkList'

import type { ServerProject } from '../../projects/contract'
import type { ProjectWork } from './projectWork'
import type { Ref } from 'react'

export function WorkPanel({
  teamId,
  userId,
  project,
  nodes,
  settled,
  openId,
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
  settingsRef: Ref<HTMLButtonElement>
  onOpen: (id: string) => void
  onSettings: () => void
  /** In a narrow window the panel is a screen, and this leads back to the chat. */
  onBack: () => void
  onClose: () => void
}) {
  return (
    <>
      <header className="project-home-bar">
        <IconButton
          label={t('Back')}
          className="project-home-narrow"
          icon={<ArrowLeft aria-hidden className="rtl:rotate-180" />}
          onClick={onBack}
        />
        <h2>{t('Tasks')}</h2>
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
      {nodes.length > 0 ? (
        <WorkList
          nodes={nodes}
          label={t('Tasks')}
          scope={{ userId, teamId, workId: `project:${project.id}` }}
          settled={settled}
          selectedId={openId}
          onOpen={onOpen}
        />
      ) : (
        <div className="project-home-empty">
          <ProjectGomo projectId={project.id} className="mx-auto size-12" />
          <h3>{t('No tasks yet')}</h3>
          <p>{t('Ask the Bot in the chat, and its work shows here.')}</p>
        </div>
      )}
    </>
  )
}
