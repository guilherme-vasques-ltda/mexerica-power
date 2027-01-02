// The delivery summary action (MEP-1297): on a completed task, in the deliverables list and on
// a deliverable page, open the newest walkthrough of the conversation or ask its Bot for one.
import { useQuery } from '@tanstack/react-query'
import { BookOpen, MessageSquare } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { deliverySummarySession } from '../model'
import { useTeamConversations } from '../useTeamConversations'

import { openDeliverablesPage } from './navigation'
import { deliverablesListQuery, useDeliverablesEnabled } from './queries'
import {
  conversationCanAskDeliverables,
  newestWalkthrough,
  requestDeliverySummary,
  sendFailure,
} from './summary'

import type { ButtonProps } from '../../../components/ui/button'
import type { AreaTask } from '../model'
import type { DeliverableSummary } from './contract'

type Look = { size?: ButtonProps['size']; variant?: ButtonProps['variant'] }

/** The action itself, for a conversation whose Bot has the deliverables tool. */
function DeliverySummary({
  teamId,
  projectId,
  sessionId,
  size = 'xs',
  variant = 'secondary',
}: { teamId: string; projectId: string; sessionId: string } & Look) {
  const enabled = useDeliverablesEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const ready = enabled && Boolean(userId)
  const guides = useQuery(
    {
      ...deliverablesListQuery(teamId, userId, projectId, { kind: 'walkthrough' }),
      enabled: ready,
    },
    queryClient,
  )
  const [asking, setAsking] = useState(false)
  const busy = useRef(false)

  if (!ready || !guides.data) return null
  const guide = newestWalkthrough(guides.data, sessionId)

  if (guide)
    return (
      <Button
        size={size}
        variant={variant}
        onClick={() => openDeliverablesPage(teamId, projectId, guide.id)}
      >
        <BookOpen className="size-3.5" aria-hidden />
        {t('See walkthrough')}
      </Button>
    )
  const ask = () => {
    if (busy.current) return
    busy.current = true
    setAsking(true)
    requestDeliverySummary(teamId, sessionId)
      .then(
        () => toast.success(t('Walkthrough requested from the Bot.')),
        (error: unknown) => {
          const title = sendFailure(error, t('Could not ask for the walkthrough. Try again.'))

          toast.apiError(title, error, { fallback: '' })
        },
      )
      .finally(() => {
        busy.current = false
        setAsking(false)
      })
  }

  return (
    <Button size={size} variant={variant} disabled={asking} onClick={ask}>
      <MessageSquare className="size-3.5" aria-hidden />
      {asking ? t('Asking…') : t('Ask for walkthrough')}
    </Button>
  )
}

/** The summary action beside a completed task in the Projects area, when it is eligible. */
export function TaskDeliverySummary({
  task,
  summary,
}: {
  task: AreaTask
  summary?: { teamId: string; projectId: string }
}) {
  const sessionId = summary ? deliverySummarySession(task, summary.projectId) : null

  if (!summary || !sessionId) return null

  return (
    <DeliverySummary
      teamId={summary.teamId}
      projectId={summary.projectId}
      sessionId={sessionId}
      variant="ghost"
    />
  )
}

/** The summary action of a deliverable, in the list and in its header, when its conversation
 *  can have deliverables. */
export function DeliverableSummaryAction({
  teamId,
  item,
  ...look
}: {
  teamId: string
  item: Pick<DeliverableSummary, 'kind' | 'projectId' | 'source'>
} & Look) {
  const sessionId = item.kind === 'walkthrough' ? undefined : item.source.sessionId
  const sessions = useTeamConversations(teamId, Boolean(sessionId))

  if (!sessionId) return null
  const conversation = sessions?.find((row) => row.sessionId === sessionId)

  if (!conversationCanAskDeliverables(conversation, item.projectId)) return null

  return (
    <DeliverySummary teamId={teamId} projectId={item.projectId} sessionId={sessionId} {...look} />
  )
}
