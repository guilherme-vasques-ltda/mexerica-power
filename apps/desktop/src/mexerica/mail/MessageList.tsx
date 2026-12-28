// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Archive, Mail, MailOpen, RefreshCw, Search, Star, StarOff, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { describeMailError, mailError, mailErrorCode } from './errors'
import { MessageRow } from './MessageRow'
import { listedMessages, messageKey, selectionBatches } from './model'
import { ListSkeleton } from './parts'
import { mailKeys, useMailList } from './queries'
import { SearchFilters } from './SearchFilters'

import type { MailScope } from './client'
import type {
  MailAccount,
  MessageAction,
  MessageSummary,
} from '../../../shared/mexerica/mail-contract'
import type { MailPlace } from './queries'
import type { ActionBatch } from './use-mail-actions'
import type { ReactNode } from 'react'

const SEARCH_DELAY_MS = 350

const ACTIONS: { action: MessageAction; label: () => string; icon: typeof Archive }[] = [
  { action: 'archive', label: () => t('Archive'), icon: Archive },
  { action: 'trash', label: () => t('Move to trash'), icon: Trash2 },
  { action: 'read', label: () => t('Mark as read'), icon: MailOpen },
  { action: 'unread', label: () => t('Mark as unread'), icon: Mail },
  { action: 'star', label: () => t('Add star'), icon: Star },
  { action: 'unstar', label: () => t('Remove star'), icon: StarOff },
]

/** A refusal that changes what the rest of the page shows: the account or the plugin. */
function useRefreshOnRefusal(scope: MailScope, code: string | undefined) {
  useEffect(() => {
    if (code === 'mail_sign_in_failed')
      void queryClient.invalidateQueries({ queryKey: mailKeys.accounts(scope) })
    if (code === 'mail_inactive')
      void queryClient.invalidateQueries({ queryKey: mailKeys.state(scope) })
  }, [scope, code])
}

/** A read that failed, with the way to try it again. */
function Failure({
  text,
  busy,
  onRetry,
}: {
  text: string
  busy: boolean
  onRetry: () => Promise<unknown>
}) {
  return (
    <div className="flex items-center gap-2 px-4 py-1" role="status">
      <p className="min-w-0 flex-1 text-[12px] text-status-warning">{text}</p>
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => void onRetry()}>
        {t('Try again')}
      </Button>
    </div>
  )
}

function SelectionBar({
  count,
  total,
  busy,
  onAll,
  onClear,
  onAct,
}: {
  count: number
  total: number
  busy: boolean
  onAll: (checked: boolean) => void
  onClear: () => void
  onAct: (action: MessageAction) => void
}) {
  return (
    <div className="flex min-h-8 items-center ps-5 pe-3">
      <Checkbox
        checked={count > 0 && count === total}
        indeterminate={count > 0 && count < total}
        onCheckedChange={(next) => onAll(next)}
        aria-label={t('Select all')}
      />
      {count > 0 ? (
        <>
          <span className="ms-2 me-auto min-w-0 truncate text-[12px] text-secondary" role="status">
            {t('{count} selected', { count })}
          </span>
          {ACTIONS.map(({ action, label, icon: Icon }) => (
            <IconButton
              key={action}
              size="sm"
              label={label()}
              icon={<Icon aria-hidden />}
              disabled={busy}
              onClick={() => onAct(action)}
            />
          ))}
          <IconButton size="sm" label={t('Clear selection')} icon={<X />} onClick={onClear} />
        </>
      ) : (
        <span className="ms-2 text-[12px] text-tertiary">{t('Select all')}</span>
      )}
    </div>
  )
}

export function MessageList({
  scope,
  place,
  accounts,
  showRecipients,
  searchFilters,
  openKey,
  busy,
  notices,
  onOpen,
  onAct,
}: {
  scope: MailScope
  place: MailPlace
  accounts: MailAccount[]
  showRecipients: boolean
  /** The server knows the filters by date, Cc and read. */
  searchFilters: boolean
  openKey: string | null
  busy: boolean
  /** Accounts of the merged view that show nothing, and why. */
  notices?: ReactNode
  onOpen: (message: MessageSummary) => void
  onAct: (batches: ActionBatch[], action: MessageAction) => Promise<boolean>
}) {
  const input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const list = useMailList(scope, place, q)

  useEffect(() => {
    const next = typed.trim()

    if (next === q) return
    const timer = setTimeout(() => {
      setQ(next)
      setSelected(new Set())
    }, SEARCH_DELAY_MS)

    return () => clearTimeout(timer)
  }, [typed, q])
  const code = list.error ? mailErrorCode(list.error) : undefined

  useRefreshOnRefusal(scope, code)
  const merged = 'all' in place
  const messages = listedMessages(list.data?.pages ?? [])
  const marked = messages.filter((message) => selected.has(messageKey(message)))
  const failed = [...new Set(list.data?.pages.flatMap((page) => page.failed) ?? [])]
  const unsupported = [...new Set(list.data?.pages.flatMap((page) => page.unsupported) ?? [])]
  const named = (ids: string[]) =>
    ids.map((id) => accounts.find((account) => account.id === id)?.address ?? id).join(', ')
  const act = async (action: MessageAction) => {
    if (await onAct(selectionBatches(messages, selected), action)) setSelected(new Set())
  }
  const check = (message: MessageSummary, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current)

      if (checked) next.add(messageKey(message))
      else next.delete(messageKey(message))

      return next
    })
  const loadMore = async () => {
    const result = await list.fetchNextPage()

    if (result.isFetchNextPageError) mailError(t("Couldn't load older messages"), result.error)
  }
  let body

  if (list.isPending) body = <ListSkeleton />
  else if (!list.data)
    body = (
      <div className="space-y-2 p-4" role="status">
        <p className="text-secondary">{describeMailError(code)}</p>
        {code !== 'mail_search_unsupported' && (
          <Button size="sm" variant="secondary" onClick={() => void list.refetch()}>
            {t('Try again')}
          </Button>
        )}
      </div>
    )
  else if (!messages.length)
    body = (
      <p className="p-4 text-secondary" role="status">
        {q ? t('No message matches this search.') : t('No messages here.')}
      </p>
    )
  else
    body = (
      <ul className="space-y-0.5 px-3">
        {messages.map((message) => (
          <MessageRow
            key={messageKey(message)}
            message={message}
            account={
              merged ? accounts.find((account) => account.id === message.accountId) : undefined
            }
            showRecipients={showRecipients}
            open={openKey === messageKey(message)}
            checked={selected.has(messageKey(message))}
            onCheck={(checked) => check(message, checked)}
            onOpen={() => onOpen(message)}
          />
        ))}
      </ul>
    )

  return (
    <>
      <div className="flex items-center gap-2 p-3 pb-2 @3xl/mail:pr-[var(--dock-toggle-pad)] @5xl/mail:pr-3">
        <InputGroup className="flex h-8 flex-1 items-center gap-2 rounded-md border border-line-control bg-surface-sheet px-2.5">
          <Search className="h-3.5 w-3.5 text-tertiary" aria-hidden />
          <InputGroupInput
            ref={input}
            className="text-[13px] text-primary placeholder:text-tertiary"
            aria-label={t('Search email')}
            placeholder={t('Search email')}
            maxLength={300}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          {searchFilters && (
            <SearchFilters
              field={input}
              onPick={(filter) => setTyped((now) => `${now.trimEnd()} ${filter}`.trimStart())}
            />
          )}
        </InputGroup>
        <IconButton
          label={t('Refresh')}
          icon={<RefreshCw />}
          disabled={list.isFetching}
          onClick={() => void queryClient.invalidateQueries({ queryKey: mailKeys.lists(scope) })}
        />
      </div>
      {messages.length > 0 && (
        <SelectionBar
          count={marked.length}
          total={messages.length}
          busy={busy}
          onAll={(checked) => setSelected(new Set(checked ? messages.map(messageKey) : []))}
          onClear={() => setSelected(new Set())}
          onAct={(action) => void act(action)}
        />
      )}
      {notices}
      {/* What was loaded stays; this says it may be behind. */}
      {list.isRefetchError && (
        <Failure text={describeMailError(code)} busy={list.isFetching} onRetry={list.refetch} />
      )}
      {failed.length > 0 && !list.isRefetchError && (
        <Failure
          text={t("Couldn't load: {accounts}", { accounts: named(failed) })}
          busy={list.isFetching}
          onRetry={list.refetch}
        />
      )}
      {unsupported.length > 0 && (
        <p className="px-4 py-1 text-[12px] text-status-warning" role="status">
          {t('This search does not work in: {accounts}', { accounts: named(unsupported) })}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {body}
        {list.hasNextPage && (
          <div className="flex justify-center pt-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={list.isFetchingNextPage}
              onClick={() => void loadMore()}
            >
              {list.isFetchingNextPage ? t('Loading…') : t('Load older messages')}
            </Button>
          </div>
        )}
      </div>
    </>
  )
}
