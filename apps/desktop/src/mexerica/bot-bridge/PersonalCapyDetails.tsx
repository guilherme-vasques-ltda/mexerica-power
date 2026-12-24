import { ArrowUp, RefreshCw } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, inputGroupControlClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { call, statusText, useCapy } from './personal-capy-queries'
import {
  capyConnectionState,
  editDraft,
  readDraft,
  sendDraft,
  subscribeCapyConnection,
} from './personal-capy-session'
import { CapyAvatar, QueryState } from './PersonalCapyStates'

import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'
import type { Captain, History, Scope } from './personal-capy-queries'

/** The reading column of a chat, shared by the header, the messages and the composer. */
const column = 'mx-auto w-full max-w-[760px] px-4'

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
    <div data-ph-mask="" className="flex min-h-0 min-w-0 flex-1 flex-col text-[13px]">
      <div className={`${column} flex shrink-0 items-center gap-2 py-2`}>
        <CapyAvatar face={data?.captain.face ?? captain.face} />
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-medium text-main" dir="auto">
          {data?.captain.name || 'Capy'}
        </h2>
        {data && (
          <span className="shrink-0 text-[12px] text-secondary">
            {statusText(data.captain.status)}
          </span>
        )}
        <IconButton
          label={t('Refresh')}
          disabled={history.isFetching}
          icon={<RefreshCw />}
          onClick={() => void history.refetch()}
        />
      </div>
      {!data ? (
        <div className={`${column} min-h-0 flex-1 py-4`}>
          <QueryState query={history} />
        </div>
      ) : (
        <Transcript data={data} page={page} move={setPage} />
      )}
      <div className={`${column} shrink-0 pb-4`}>
        {(page.before || page.after) && (
          <Button variant="ghost" size="xs" onClick={latest}>
            {t('Latest')}
          </Button>
        )}
        <Composer scope={scope} target={target} data={data} refresh={latest} />
      </div>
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
  const face = data.captain.face
  const follows = useRef(true)

  useLayoutEffect(() => {
    const viewport = end.current

    if (viewport && follows.current && !page.before && !page.after)
      viewport.scrollTop = viewport.scrollHeight
  }, [items, page])

  return (
    <div
      className="selectable min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin"
      ref={end}
      onScroll={({ currentTarget: el }) => {
        follows.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24
      }}
    >
      <div className={`${column} space-y-4 py-4`}>
        {beforeCursor && beforeCursor !== page.before && (
          <Button size="xs" variant="ghost" onClick={() => move({ before: beforeCursor })}>
            {t('Load older messages')}
          </Button>
        )}
        {!items.length && (
          <p className="text-secondary">{t('No messages to show on this page.')}</p>
        )}
        <ol className="space-y-4" aria-label={t('Conversation')}>
          {items.map((message) =>
            message.source === 'user' ? (
              <li key={message.id} className="flex justify-end">
                <div
                  dir="auto"
                  className="user-message-bubble chat-bubble-mine max-w-[85%] min-w-0 rounded-2xl rounded-tr-md px-3.5 py-2 break-words"
                >
                  <span className="sr-only">{t('Message')}</span>
                  <MessageResponse disableRawHtml>{message.text}</MessageResponse>
                </div>
              </li>
            ) : (
              <li key={message.id} className="flex gap-2">
                <CapyAvatar face={face} />
                <div className="min-w-0 flex-1">
                  <div dir="auto" className="text-[12px] font-medium text-secondary">
                    {data.captain.name}
                  </div>
                  <div dir="auto">
                    <MessageResponse disableRawHtml>{message.text}</MessageResponse>
                  </div>
                </div>
              </li>
            ),
          )}
        </ol>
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
  const id = JSON.stringify([
    scope.userId,
    scope.teamId,
    scope.epoch,
    target.revision,
    target.projectId,
    target.captain,
  ])
  const draft = useSyncExternalStore(subscribeCapyConnection, () => readDraft(id))
  const uncertain = draft.clientKey && !draft.pending
  const [queued, setQueued] = useState<string>()

  useEffect(() => {
    if (!queued) return
    const timeout = setTimeout(() => setQueued(undefined), 5000)

    return () => clearTimeout(timeout)
  }, [queued])

  if (queued && (!data || draft.text || data.items.some((item) => item.id === queued)))
    setQueued(undefined)
  if (!data) return null

  return (
    <form
      className="space-y-2 border-t border-line-control pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (capyConnectionState().version !== scope.connectionVersion) return
        const form = event.currentTarget

        void sendDraft(id, (text, clientKey) =>
          call<Receipt>(scope, { kind: 'capy-send', ...target, text, clientKey }),
        ).then((receipt) => {
          if (!form.isConnected) return
          setQueued(receipt)
          refresh()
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
          disabled={draft.pending}
          value={draft.text}
          onChange={(event) => editDraft(id, event.target.value)}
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
        <Button type="submit" size="sm" disabled={!draft.text.trim() || draft.pending}>
          <ArrowUp className="size-3.5" aria-hidden />
          {draft.pending ? t('Sending…') : uncertain ? t('Try again') : t('Send')}
        </Button>
      </InputGroup>
      {uncertain && (
        <p role="alert" className="text-[12px] text-secondary">
          {t('Could not confirm what happened to this message.')}
        </p>
      )}
      {queued && (
        <p role="status" className="text-[12px] text-secondary">
          {t('Queued')} · Capy
        </p>
      )}
    </form>
  )
}
