// A project's Linear issues. It can be mounted anywhere: it gets the team, the project and the
// open issue, and says when another should open.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useCapability } from '../projects/queries'

import { useIssueChange } from './actions'
import { Header } from './Header'
import { LinkDialog } from './LinkDialog'
import { Notice } from './Notice'
import { linkQuery } from './queries'
import { Workspace } from './Workspace'

import type { LinkState } from '../../../shared/mexerica/project-issues/model'
import type { Where } from './queries'

export type ProjectIssuesProps = {
  teamId: string
  projectId: string
  projectName?: string
  /** The issue the screen is at; null for the list. */
  issueId: string | null
  onIssueChange: (issueId: string | null) => void
  onBack?: () => void
  /** Where the page that holds the issues keeps their actions; its own header goes then. */
  actionsIn?: HTMLElement | null
  /** Opens where a person connects their Linear account. */
  onConnectLinear?: () => void
  /** Opens the conversation of a Task. */
  onOpenTask?: (sessionId: string) => void
}

export function ProjectIssues(props: ProjectIssuesProps) {
  const userId = useCurrentUser()?.id ?? ''
  const supported = useCapability(props.teamId, 'issues')

  // A server from before the issues says nothing at all.
  if (!supported || !userId) return null

  return (
    <Area
      key={`${userId}:${props.teamId}:${props.projectId}`}
      at={{ teamId: props.teamId, userId, projectId: props.projectId }}
      props={props}
    />
  )
}

function Area({ at, props }: { at: Where; props: ProjectIssuesProps }) {
  const link = useQuery(linkQuery(at), queryClient)
  const state = link.data

  if (state?.linked && state.access === 'ok')
    return <Workspace key={state.link.generation} at={at} state={state} props={props} />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {props.actionsIn === undefined && (
        <Header projectName={props.projectName} onBack={props.onBack} />
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {state ? (
          <Unseen at={at} state={state} props={props} onRetry={() => void link.refetch()} />
        ) : link.isError ? (
          <Notice
            title={t('Could not load the issues')}
            text={t('Check your connection and try again.')}
          >
            <Button size="sm" onClick={() => void link.refetch()}>
              {t('Try again')}
            </Button>
          </Notice>
        ) : (
          <p role="status" className="m-auto text-[13px] text-tertiary">
            {t('Loading…')}
          </p>
        )}
      </div>
    </div>
  )
}

/** Not linked, or linked to something this person cannot see: no name is shown. */
function Unseen({
  at,
  state,
  props,
  onRetry,
}: {
  at: Where
  state: Exclude<LinkState, { access: 'ok' }>
  props: ProjectIssuesProps
  onRetry: () => void
}) {
  const [linking, setLinking] = useState(false)
  const change = useIssueChange(at)
  const connect = props.onConnectLinear && (
    <Button size="sm" onClick={props.onConnectLinear}>
      {state.access === 'reconnect' ? t('Reconnect my account') : t('Connect my account')}
    </Button>
  )
  const unlink = state.linked && state.canEdit && (
    <Button
      variant="ghost"
      size="sm"
      disabled={change.isPending}
      onClick={() =>
        change.mutate({
          op: { kind: 'projectIssueUnlink', projectId: at.projectId },
          failed: t('Could not unlink'),
        })
      }
    >
      {t('Unlink from Linear')}
    </Button>
  )

  if (!state.linked)
    return (
      <>
        <Notice
          title={
            state.canEdit
              ? t('Link this project to Linear')
              : t('This project is not linked to Linear yet')
          }
          text={
            state.canEdit
              ? t('The issues show up here and the Agent keeps Linear up to date while it works.')
              : t('Whoever made the project, or an admin, can link it.')
          }
        >
          {state.canEdit && (
            <Button size="sm" onClick={() => setLinking(true)}>
              {t('Link to Linear')}
            </Button>
          )}
        </Notice>
        {linking && (
          <LinkDialog at={at} onClose={() => setLinking(false)} onConnect={props.onConnectLinear} />
        )}
      </>
    )
  if (state.access === 'unavailable')
    return (
      <Notice
        title={t('Linear did not answer')}
        text={t('This project is linked to Linear. Try again in a moment.')}
      >
        <Button size="sm" onClick={onRetry}>
          {t('Try again')}
        </Button>
        {unlink}
      </Notice>
    )
  if (state.connected)
    return (
      <Notice
        title={t('Your Linear account has no access to this Linear team')}
        text={t('Ask whoever manages this Linear workspace for access, then try again.')}
      >
        <Button size="sm" onClick={onRetry}>
          {t('Try again')}
        </Button>
        {props.onConnectLinear && (
          <Button variant="secondary" size="sm" onClick={props.onConnectLinear}>
            {t('Connect another account')}
          </Button>
        )}
        {unlink}
      </Notice>
    )

  return (
    <Notice
      title={
        state.access === 'reconnect'
          ? t('Reconnect your Linear to see the issues')
          : t('Connect your Linear to see the issues')
      }
      text={t(
        'This project is linked to Linear. Each person sees only what their own account allows.',
      )}
    >
      {connect}
      {unlink}
    </Notice>
  )
}
