import { useQuery } from '@tanstack/react-query'
import { ListChecks } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ProjectError } from '../../projects/client'
import { useCapability, useServerProject } from '../../projects/queries'
import { requestRulesQuery } from '../../projects/request-rules'

type Props = { teamId: string; projectId: string; sessionId?: string }

export function ProjectRulePreview(props: Props) {
  const userId = useCurrentUser()?.id
  const { project } = useServerProject(props.teamId, props.projectId)

  if (!userId || project?.createdBy !== userId || project.visibility !== 'private') return null

  return <RequestRules {...props} userId={userId} />
}

export function ProjectRuleReceipt(props: Props) {
  const userId = useCurrentUser()?.id

  return userId ? <RequestRules {...props} userId={userId} /> : null
}

function RequestRules({ teamId, projectId, sessionId, userId }: Props & { userId: string }) {
  const supported = useCapability(teamId, 'ruleReceipt')
  const [open, setOpen] = useState(false)
  const query = useQuery(
    { ...requestRulesQuery(teamId, userId, projectId, sessionId), enabled: supported && open },
    queryClient,
  )
  const denied = query.error instanceof ProjectError && [403, 404].includes(query.error.status)

  if (!supported || denied) return null

  const lines = query.data && 'rules' in query.data ? query.data.rules : undefined

  return (
    <details
      className="px-3 py-1.5 text-xs text-secondary"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="w-fit cursor-pointer rounded-sm p-1 font-medium focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
        <ListChecks aria-hidden className="mx-1 inline size-3.5 text-link" />
        {sessionId ? t('Included with the first request') : t('What may accompany the request')}
      </summary>
      {open && (
        <div className="max-h-40 space-y-1 overflow-y-auto px-3 py-1">
          {!sessionId && <p>{t('The rules can change before the Agent gets the request.')}</p>}
          {sessionId && lines && (
            <p>{t('These project rules reached the Agent with the first request.')}</p>
          )}
          {query.isPending || query.isFetching ? (
            <p role="status">{t('Loading…')}</p>
          ) : query.isError || !lines ? (
            <div className="flex items-center gap-2">
              <p role="status">{t('Unavailable')}</p>
              <Button size="xs" variant="ghost" onClick={() => void query.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          ) : lines.length ? (
            <ul className="list-disc space-y-1 ps-4">
              {lines.map((line, index) => (
                <li key={index} className="break-words">
                  {'text' in line
                    ? line.text
                    : t('Rule text is unavailable after an edit or deletion.')}
                </li>
              ))}
            </ul>
          ) : (
            <p>{sessionId ? t('No project rules were included.') : t('No rules in force yet.')}</p>
          )}
        </div>
      )}
    </details>
  )
}
