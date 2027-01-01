// The Issues tab: what is open, and the Task on each, without leaving the chat.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { LinkDialog } from '../LinkDialog'
import { linkQuery } from '../queries'
import { openConnectors } from '../openConnectors'

import { PanelList } from './PanelList'

import type { Where } from '../queries'

export type IssuePanelProps = {
  teamId: string
  userId: string
  projectId: string
  /** The full list when no issue is named. */
  onOpenIssues: (issueId?: string) => void
  onOpenTask: (sessionId: string) => void
}

function Message({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 px-5 py-8 text-center">
      <p className="text-[13px] text-secondary">{text}</p>
      {children}
    </div>
  )
}

export function IssuePanel({
  teamId,
  userId,
  projectId,
  onOpenIssues,
  onOpenTask,
}: IssuePanelProps) {
  const at: Where = { teamId, userId, projectId }
  const link = useQuery({ ...linkQuery(at), enabled: Boolean(userId) }, queryClient)
  const [linking, setLinking] = useState(false)
  const state = link.data

  if (!state)
    return link.isError ? (
      <Message text={t('Could not load the issues')}>
        <Button size="sm" onClick={() => void link.refetch()}>
          {t('Try again')}
        </Button>
      </Message>
    ) : (
      <p role="status" className="px-4 py-3 text-[13px] text-tertiary">
        {t('Loading…')}
      </p>
    )
  if (!state.linked)
    return (
      <Message
        text={
          state.canEdit
            ? t('Link this project to Linear')
            : t('Whoever made the project, or an admin, can link it.')
        }
      >
        {state.canEdit && (
          <Button size="sm" onClick={() => setLinking(true)}>
            {t('Link to Linear')}
          </Button>
        )}
        {linking && (
          <LinkDialog
            at={at}
            onClose={() => setLinking(false)}
            onConnect={() => openConnectors(teamId)}
          />
        )}
      </Message>
    )
  if (state.access === 'unavailable')
    return (
      <Message text={t('Linear did not answer')}>
        <Button size="sm" onClick={() => void link.refetch()}>
          {t('Try again')}
        </Button>
      </Message>
    )
  if (state.access === 'none' && state.connected)
    return (
      <Message text={t('Your Linear account has no access to this Linear team')}>
        <p className="text-[13px] text-tertiary">
          {t('Ask whoever manages this Linear workspace for access, then try again.')}
        </p>
        <Button size="sm" onClick={() => void link.refetch()}>
          {t('Try again')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => openConnectors(teamId)}>
          {t('Connect another account')}
        </Button>
      </Message>
    )
  if (state.access !== 'ok')
    return (
      <Message
        text={
          state.access === 'reconnect'
            ? t('Reconnect your Linear to see the issues')
            : t('Connect your Linear to see the issues')
        }
      >
        <Button size="sm" onClick={() => openConnectors(teamId)}>
          {state.access === 'reconnect' ? t('Reconnect my account') : t('Connect my account')}
        </Button>
      </Message>
    )

  return (
    <PanelList
      key={state.link.generation}
      at={at}
      canWrite={state.canWrite}
      onOpenIssues={onOpenIssues}
      onOpenTask={onOpenTask}
    />
  )
}
