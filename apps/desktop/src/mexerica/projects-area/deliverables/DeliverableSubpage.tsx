import { t } from '../../../i18n'
import { useProjectPageHome } from '../../projects/page-home'
import { ProjectPageFrame } from '../../projects/PageFrame'
import { openProjectPage } from '../../projects/project-page'
import { useServerProject } from '../../projects/queries'

import { openDeliverablesPage } from './navigation'

import type { ReactNode } from 'react'

/** A page under a project's deliverables (the trash, a version history), with the crumbs back to
 *  the project, the list and, when given, the deliverable. */
export function DeliverableSubpage({
  teamId,
  projectId,
  item,
  label,
  wide = false,
  children,
}: {
  teamId: string
  projectId: string
  item?: { id: string; title: string }
  label: string
  wide?: boolean
  children: ReactNode
}) {
  const { area, onClose } = useProjectPageHome(teamId)
  const { project } = useServerProject(teamId, projectId)
  const trail = [
    ...(project ? [{ label: project.name, go: () => openProjectPage(teamId, projectId) }] : []),
    { label: t('Deliverables'), go: () => openDeliverablesPage(teamId, projectId) },
    ...(item
      ? [{ label: item.title, go: () => openDeliverablesPage(teamId, projectId, item.id) }]
      : []),
    { label },
  ]

  return (
    <ProjectPageFrame area={area} onClose={onClose} trail={trail} wide={wide}>
      <h1 className="mb-4 text-[22px] font-semibold text-main">{label}</h1>
      {children}
    </ProjectPageFrame>
  )
}
