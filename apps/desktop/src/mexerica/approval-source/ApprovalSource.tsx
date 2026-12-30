import { ExternalLink, MessageSquareQuote } from 'lucide-react'
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'

import { accountLeft, showsUser } from '../../app/accountStorage'
import { ChatLinkMenuContext } from '../../components/agent/chatLinkMenuContext'
import { openChannelAtPost } from '../../components/channels/postJump'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { useApprovalSource } from './query'

import type { ApprovalSourceRequest } from '../../../shared/mexerica/approval-source'

export function ApprovalSource({ request }: { request: ApprovalSourceRequest }) {
  const userId = useCurrentUser()?.id

  return userId ? (
    <SourceDisclosure
      key={JSON.stringify(queryKeys.approvalSource(userId, request))}
      userId={userId}
      request={request}
    />
  ) : null
}

type Scope = { userId: string; request: ApprovalSourceRequest }

function SourceDisclosure({ userId, request }: Scope) {
  const [open, setOpen] = useState(false)
  const panelId = useId()

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ms-2 gap-1.5 px-2"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        <MessageSquareQuote aria-hidden className="size-3.5" />
        {open ? t('Hide source') : t('Show source')}
      </Button>
      {open && (
        <div id={panelId} className="flex w-full flex-col items-start gap-1">
          <SourceMessage userId={userId} request={request} />
        </div>
      )}
    </div>
  )
}

function SourceMessage({ userId, request }: Scope) {
  const query = useApprovalSource(userId, request)
  const links = useContext(ChatLinkMenuContext)
  const active = useRef(false)

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])

  const openOriginal = async () => {
    const answer = await query.refetch()
    const source = answer.isSuccess ? answer.data : null

    if (!active.current || accountLeft() || !showsUser(userId) || !links || !source) return
    const href = `/teams/${encodeURIComponent(request.teamId)}/agent/${encodeURIComponent(source.channelId)}`

    if (links.open(href, false))
      openChannelAtPost(source.channelId, source.messageId, {
        onMissing: () => toast.info(t('Source unavailable')),
        stillGo: () => !accountLeft() && showsUser(userId),
      })
  }

  if (query.isPending || (query.isFetching && !query.isFetchedAfterMount))
    return (
      <span role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </span>
    )
  if (query.isError)
    return (
      <Button type="button" variant="ghost" size="sm" onClick={() => void query.refetch()}>
        {t('Retry loading source')}
      </Button>
    )
  if (!query.data)
    return (
      <span role="status" className="text-[12.5px] text-secondary">
        {t('Source unavailable')}
      </span>
    )

  return (
    <>
      <div className="w-full min-w-0 space-y-1 rounded-lg bg-surface-sunken px-3 py-2.5">
        <p className="text-[12px] text-secondary">{t('The Agent quoted this message.')}</p>
        <blockquote
          dir="auto"
          className="selectable max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-start text-[13px] text-main"
        >
          {query.data.text}
        </blockquote>
      </div>
      {links && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ms-2 gap-1.5 px-2"
          onClick={() => void openOriginal()}
        >
          <ExternalLink aria-hidden className="size-3.5" />
          {t('Open original message')}
        </Button>
      )}
    </>
  )
}
