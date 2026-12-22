import { useMutation } from '@tanstack/react-query'
import { ArrowUp, RefreshCw } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, inputGroupControlClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { call, statusText, useCapy } from './personal-capy-queries'
import { capyConnectionState } from './personal-capy-session'
import { CapyMark, QueryState } from './PersonalCapyStates'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { Captain, History, Scope } from './personal-capy-queries'

type Page = { before?: string; after?: string }
type Receipt = { id: string; deduped: boolean }

export function CapyHistory({
  scope,
  captain,
  revision,
}: {
  scope: Scope
  captain: Captain
  revision: string
}) {
  const [page, setPage] = useState<Page>({})
  const target = { captain: captain.id, projectId: captain.projectId, revision }
  const history = useCapy<History>(scope, { kind: 'capy-history', ...target, ...page })
  const data = history.isSuccess ? history.data : null
  const latest = () => {
    if (page.before || page.after) setPage({})
    else void history.refetch()
  }

  return (
    <div data-ph-mask="" className="space-y-3 px-5 pb-5 text-[13px]">
      <div className="flex items-center gap-2">
        <CapyMark />
        <h3 className="min-w-0 flex-1 truncate font-medium text-main" dir="auto">
          {data?.captain.name || 'Capy'}
        </h3>
        {data && (
          <span className="text-[12px] text-secondary">{statusText(data.captain.status)}</span>
        )}
        <IconButton
          label={t('Refresh')}
          disabled={history.isFetching}
          icon={<RefreshCw />}
          onClick={() => void history.refetch()}
        />
      </div>
      {!data ? (
        <QueryState query={history} />
      ) : (
        <Transcript data={data} page={page} move={setPage} />
      )}
      {(page.before || page.after) && (
        <Button variant="ghost" size="xs" onClick={latest}>
          {t('Latest')}
        </Button>
      )}
      <Composer scope={scope} target={target} data={data} refresh={latest} />
    </div>
  )
}

function Transcript({
  data,
  page,
  move,
}: {
  data: History
  page: Page
  move: (page: Page) => void
}) {
  const { items, cursor, beforeCursor } = data
  const end = useRef<HTMLDivElement>(null)
  const follows = useRef(true)

  useLayoutEffect(() => {
    const viewport = end.current

    if (viewport && follows.current && !page.before && !page.after)
      viewport.scrollTop = viewport.scrollHeight
  }, [items, page])

  return (
    <div className="space-y-2">
      {beforeCursor && beforeCursor !== page.before && (
        <Button size="xs" variant="ghost" onClick={() => move({ before: beforeCursor })}>
          {t('Load older messages')}
        </Button>
      )}
      <div
        className="max-h-[40vh] space-y-3 overflow-y-auto overscroll-contain py-1"
        ref={end}
        onScroll={({ currentTarget: el }) => {
          follows.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
        }}
      >
        {!items.length && (
          <p className="text-secondary">{t('No messages to show on this page.')}</p>
        )}
        <ol className="space-y-3" aria-label={t('Conversation')}>
          {items.map((message) => (
            <li
              key={message.id}
              className={
                message.source === 'user'
                  ? 'user-message-bubble ms-auto w-fit max-w-full px-3 py-2'
                  : 'py-1'
              }
            >
              <div dir="auto" className="text-[12px] font-medium text-secondary">
                {message.source === 'assistant' ? data.captain.name : t('Message')}
              </div>
              <p dir="auto" className="selectable whitespace-pre-wrap wrap-anywhere text-main">
                {message.text}
              </p>
            </li>
          ))}
        </ol>
      </div>
      {cursor &&
        (cursor === page.after ? (
          <p role="status" className="text-secondary">
            {t('Waiting')}
          </p>
        ) : (
          <Button size="xs" variant="secondary" onClick={() => move({ after: cursor })}>
            {t('Next page')}
          </Button>
        ))}
    </div>
  )
}

function Composer({
  scope,
  target,
  data,
  refresh,
}: {
  scope: Scope
  target: CapyTarget
  data: History | null
  refresh: () => void
}) {
  const [text, setText] = useState('')
  const key = useRef<string | null>(null)
  const sending = useRef(false)
  const send = useMutation(
    {
      gcTime: 0,
      networkMode: 'always',
      retry: false,
      mutationFn: async () => {
        if (!data || capyConnectionState().version !== scope.connectionVersion)
          throw new Error('Connection changed')
        key.current ??= crypto.randomUUID()

        return call<Receipt>(scope, {
          kind: 'capy-send',
          ...target,
          text: text.trim(),
          clientKey: key.current,
        })
      },
      onSettled: () => {
        sending.current = false
      },
    },
    queryClient,
  )

  if (!data) return null

  const confirmed = send.data && data.items.some((item) => item.id === send.data.id)

  return (
    <form
      className="space-y-2 border-t border-line-control pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!text.trim() || sending.current) return
        sending.current = true
        send.mutate(undefined, {
          onSuccess: () => {
            key.current = null
            setText('')
            refresh()
          },
          onError: refresh,
        })
      }}
    >
      <p className="text-[12px] text-secondary">
        {t('Anyone with access to this chat in Capy can read your message.')}
      </p>
      <InputGroup className="flex items-end gap-2 rounded-xl border border-line-control bg-surface p-2">
        <textarea
          rows={2}
          maxLength={4000}
          dir="auto"
          aria-label={t('Message to the captain')}
          placeholder={t('Message to the captain')}
          className={`${inputGroupControlClass} min-w-0 flex-1 resize-none px-1 py-1 text-[13px] text-main placeholder:text-tertiary`}
          disabled={send.isPending}
          value={text}
          onChange={(event) => {
            key.current = null
            setText(event.target.value)
            if (send.isError) send.reset()
          }}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return
            event.preventDefault()
            if (!event.repeat) event.currentTarget.form?.requestSubmit()
          }}
        />
        <Button type="submit" size="sm" disabled={!text.trim() || send.isPending}>
          <ArrowUp className="size-3.5" aria-hidden />
          {send.isPending ? t('Sending…') : send.isError ? t('Try again') : t('Send')}
        </Button>
      </InputGroup>
      {send.isError && (
        <p role="alert" className="text-[12px] text-secondary">
          {t('Could not confirm what happened to this message.')}
        </p>
      )}
      {send.data && !confirmed && (
        <p role="status" className="text-[12px] text-secondary">
          {t('Queued')} · Capy
        </p>
      )}
    </form>
  )
}
