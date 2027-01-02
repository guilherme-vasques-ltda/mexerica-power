// The way into a project's workflows (MEP-1389): a button on the project page, shown only when
// the server offers workflows.
import { Workflow } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { openWorkflowsPage } from './navigation'
import { useWorkflowsEnabled } from './queries'

export function WorkflowsEntry({ teamId, projectId }: { teamId: string; projectId: string }) {
  const enabled = useWorkflowsEnabled(teamId)

  if (!enabled) return null

  return (
    <Button size="sm" variant="secondary" onClick={() => openWorkflowsPage(teamId, projectId)}>
      <Workflow aria-hidden className="size-3.5" />
      {t('Workflows')}
    </Button>
  )
}
