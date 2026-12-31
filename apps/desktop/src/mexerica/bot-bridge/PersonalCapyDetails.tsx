import { clsx } from 'clsx'
import { RefreshCw } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { ChatColumn } from '../../components/agent/panel/ChatColumn'
import { Button } from '../../components/ui/button'
import { HeaderEdge } from '../../components/ui/header-edge'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { useCapyHealth, useCapyRefused } from './personal-capy-health'
import { statusText, useCapy } from './personal-capy-queries'
import {
  attemptsId,
  awaitsReply,
  observeHistory,
  readAttempts,
  settleAttempts,
  slowDown,
  subscribeCapyConnection,
} from './personal-capy-session'
import { useSavingCapyFile } from './personal-capy-saving'
import { CapyAttention } from './PersonalCapyAttention'
import { CapyComposer } from './PersonalCapyComposer'
import { CapyMessageFiles } from './PersonalCapyFiles'
import { CapyAvatar, ConversationSkeleton, QueryState, StaleNotice } from './PersonalCapyStates'
import { useCapyAttention } from './useCapyAttention'
import { useCapyFiles } from './usePersonalCapy'

import type { Captain, CapyFilePage as Page, History, Scope } from './personal-capy-queries'
import type { SavingCapyFile } from './personal-capy-saving'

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
  const view = useRef<HTMLDivElement>(null)
  const target = { captain: captain.id, projectId: captain.projectId, revision }
  const offersFiles = useCapyFiles(scope)
  const op = {
    kind: 'capy-history',
    ...target,
    ...page,
    ...(offersFiles ? { files: true as const } : {}),
  } as const
  const id = attemptsId(scope, target)
  const attempts = useSyncExternalStore(subscribeCapyConnection, () => readAttempts(id))
  const latestPage = !page.before && !page.after
  const history = useCapy<History>(scope, op, true, () => latestPage && awaitsReply(id))
  const health = useCapyHealth(scope, op)
  const refused = useCapyRefused(scope)
  const data = history.isSuccess ? history.data : null
  const attention = useCapyAttention(scope, target, data?.captain, health)

  useEffect(() => {
    if (data) observeHistory(id, data.items)
  }, [id, data, attempts])
  useEffect(() => {
    if (health.failure === 'rate_limited') slowDown(id)
  }, [id, health, attempts])
  useEffect(() => () => settleAttempts(id), [id])
  const latest = () => {
    if (page.before || page.after) setPage({})
    else void history.refetch()
  }

  const name = data?.captain.name || captain.name || 'Capy'
  const files = useSavingCapyFile({
    scope,
    target,
    captain: name,
    lost: history.isError || refused,
    refresh: () => void history.refetch(),
  })

  return (
    <div ref={view} data-ph-mask="" className="flex min-h-0 min-w-0 flex-1 flex-col text-[13px]">
      {/* Full width, so the panel button that floats at the pane's corner never covers Refresh. */}
      <div className="sheet-titlebar-row flex shrink-0 items-center gap-2 pl-3 pr-[var(--dock-toggle-pad)]">
        <div className="titlebar-drag flex min-w-0 flex-1 items-center gap-2 self-stretch overflow-hidden">
          <CapyAvatar face={data?.captain.face ?? captain.face} />
          <h2 className="min-w-0 truncate text-[13px] font-medium text-main" dir="auto">
            {name}
          </h2>
          {data && !attention.needed && (
            <span className="shrink-0 text-[12px] text-secondary">
              {statusText(data.captain.status)}
            </span>
          )}
        </div>
        <IconButton
          label={t('Refresh')}
          disabled={history.isFetching}
          icon={<RefreshCw />}
          onClick={() => void history.refetch()}
        />
      </div>
      <CapyAttention
        captain={data?.captain}
        view={attention}
        reply={() => view.current?.querySelector('textarea')?.focus()}
      />
      <HeaderEdge className="flex min-h-0 flex-1 flex-col">
        {data ? (
          <Transcript
            data={data}
            name={name}
            page={page}
            move={setPage}
            files={offersFiles ? files : undefined}
          />
        ) : history.isError ? (
          <ChatColumn className="min-h-0 flex-1 py-4">
            <QueryState query={history} scope={scope} op={op} />
          </ChatColumn>
        ) : (
          <ConversationSkeleton />
        )}
      </HeaderEdge>
      <ChatColumn className="shrink-0 pb-3">
        {(page.before || page.after) && (
          <Button variant="ghost" size="xs" onClick={latest}>
            {t('Latest')}
          </Button>
        )}
        {data && <StaleNotice health={health} />}
        <CapyComposer scope={scope} target={target} name={name} data={data} refresh={latest} />
      </ChatColumn>
      {files.dialog}
    </div>
  )
}

function Transcript({
  data,
  name,
  page,
  move,
  files,
}: {
  data: History
  name: string
  page: Page
  move: (page: Page) => void
  files?: SavingCapyFile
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
      <ChatColumn className="py-4">
        {beforeCursor && beforeCursor !== page.before && (
          <Button size="xs" variant="ghost" onClick={() => move({ before: beforeCursor })}>
            {t('Load older messages')}
          </Button>
        )}
        {!items.length && (
          <p className="text-secondary">{t('No messages to show on this page.')}</p>
        )}
        <ol className="my-4" aria-label={t('Conversation')}>
          {items.map((message, index) => {
            // The face and the name open a run of the Captain's messages, as in a Bot's chat.
            const first = items[index - 1]?.source !== message.source
            const gap = first ? 'mt-4 first:mt-0' : 'mt-1'

            return message.source === 'user' ? (
              <li key={message.id} className={clsx('flex justify-end', gap)}>
                <div
                  dir="auto"
                  className="user-message-bubble chat-bubble-mine max-w-[85%] min-w-0 rounded-2xl rounded-tr-md px-3.5 py-2 break-words"
                >
                  <span className="sr-only">{t('Message')}</span>
                  <MessageResponse
                    className="[&_li]:whitespace-pre-wrap [&_p]:whitespace-pre-wrap"
                    disableRawHtml
                    disableDiagrams
                  >
                    {message.text}
                  </MessageResponse>
                </div>
              </li>
            ) : (
              <li key={message.id} className={clsx('flex items-start gap-2.5', gap)}>
                <div className="w-[33px] shrink-0">
                  {first && <CapyAvatar face={face} size="post" />}
                </div>
                <div className="flex min-w-0 max-w-[85%] flex-col items-start gap-1">
                  {first && (
                    <div
                      dir="auto"
                      className="max-w-full truncate px-1 text-xs leading-4 font-medium text-secondary"
                    >
                      {name}
                    </div>
                  )}
                  {message.text && (
                    <div
                      dir="auto"
                      className="max-w-full rounded-2xl rounded-tl-md bg-state-selected px-3.5 py-2 break-words"
                    >
                      <MessageResponse
                        className="[&_p]:whitespace-pre-wrap"
                        disableRawHtml
                        disableDiagrams
                      >
                        {message.text}
                      </MessageResponse>
                    </div>
                  )}
                  {files && message.files && (
                    <CapyMessageFiles message={message} page={page} files={files} />
                  )}
                </div>
              </li>
            )
          })}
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
      </ChatColumn>
    </div>
  )
}
