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

import { openDeliverablesPage } from './navigation'
import { deliverablesListQuery, useDeliverablesEnabled, useDeliverySessions } from './queries'
import {
  conversationCanAskDeliverables,
  newestWalkthrough,
  requestDeliverySummary,
} from './summary'

import type { ButtonProps } from '../../../components/ui/button'
import type { Deliverable } from './contract'
import type { AreaTask } from '../model'

export function DeliverySummary({
  teamId,
  projectId,
  sessionId,
  canAsk,
  size = 'xs',
  variant = 'secondary',
}: {
  teamId: string
  projectId: string
  sessionId?: string
  /** The conversation's Bot has the deliverables tool: it belongs to the project and is not the included AI. */
  canAsk: boolean
  size?: ButtonProps['size']
  variant?: ButtonProps['variant']
}) {
  const enabled = useDeliverablesEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const ready = enabled && canAsk && Boolean(sessionId) && Boolean(userId)
  const guides = useQuery(
    {
      ...deliverablesListQuery(teamId, userId, projectId, { kind: 'walkthrough' }),
      enabled: ready,
    },
    queryClient,
  )
  const [asking, setAsking] = useState(false)
  const busy = useRef(false)

  if (!ready || !guides.data || !sessionId) return null
  const guide = newestWalkthrough(guides.data, sessionId)

  if (guide)
    return (
      <Button
        size={size}
        variant={variant}
        onClick={() => openDeliverablesPage(teamId, projectId, guide.id)}
      >
        <BookOpen className="size-3.5" aria-hidden />
        {t('See delivery summary')}
      </Button>
    )
  const ask = () => {
    if (busy.current) return
    busy.current = true
    setAsking(true)
    requestDeliverySummary(teamId, sessionId)
      .then(
        () => toast.success(t('Summary requested from the Bot.')),
        (error: unknown) =>
          toast.apiError(t('Could not ask for the delivery summary. Try again.'), error),
      )
      .finally(() => {
        busy.current = false
        setAsking(false)
      })
  }

  return (
    <Button size={size} variant={variant} disabled={asking} onClick={ask}>
      <MessageSquare className="size-3.5" aria-hidden />
      {asking ? t('Asking for the summary…') : t('Ask for delivery summary')}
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
      canAsk
      size="xs"
      variant="ghost"
    />
  )
}

/** The summary action in a deliverable's header, when its conversation can have deliverables. */
export function DeliverableSummaryAction({ teamId, item }: { teamId: string; item: Deliverable }) {
  const sessionId = item.kind === 'walkthrough' ? undefined : item.source.sessionId
  const sessions = useDeliverySessions(teamId, Boolean(sessionId))

  if (!sessionId) return null
  const conversation = sessions?.find((row) => row.sessionId === sessionId)

  if (!conversationCanAskDeliverables(conversation, item.projectId)) return null

  return (
    <DeliverySummary
      teamId={teamId}
      projectId={item.projectId}
      sessionId={sessionId}
      canAsk
      size="sm"
      variant="secondary"
    />
  )
}
