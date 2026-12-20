// The way into a project's deliverables (MEP-1296): a button on the project page, or on a
// group's page where it opens the list narrowed to the group's conversations. Shown only when
// the server offers deliverables.
import { FileText } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { openDeliverablesPage, openGroupDeliverables } from './navigation'
import { useDeliverablesEnabled } from './queries'

export function DeliverablesEntry({
  teamId,
  projectId,
  group,
}: {
  teamId: string
  projectId: string
  group?: { name: string; tasks: { sessionId?: string }[] }
}) {
  const enabled = useDeliverablesEnabled(teamId)

  if (!enabled) return null
  const open = () =>
    group
      ? openGroupDeliverables(
          teamId,
          projectId,
          group.tasks.flatMap((task) => (task.sessionId ? [task.sessionId] : [])),
          group.name,
        )
      : openDeliverablesPage(teamId, projectId)
  const button = (
    <Button size="sm" variant="secondary" onClick={open}>
      <FileText aria-hidden className="size-3.5" />
      {t('Deliverables')}
    </Button>
  )

  return group ? button : <div className="mb-4">{button}</div>
}
