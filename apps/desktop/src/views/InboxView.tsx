// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { requestPeriodConfirmation } from '../../shared/mexerica/answer-suggestion'

import { History, Inbox } from 'lucide-react'
import { useCallback, useEffect } from 'react'

import { onlyThisPress } from '../components/agent/panel/onePress'
import { EmptyState } from '../components/EmptyState'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { useAttention } from '../mexerica/berga/useAttention'
import { atRevision } from '../mexerica/decision-revision'
import { ReviewRequest } from '../mexerica/drive/ReviewInbox'
import { useDriveRequests } from '../mexerica/drive/useDriveEnabled'
import { readsApprovalDetails } from '../mexerica/inbox-approval/useApprovalScroll'
import { waitingMessages } from '../mexerica/held-messages/contract'
import { PersonalInbox } from '../mexerica/personal-inbox/PersonalInbox'
import { usePersonalInbox } from '../mexerica/personal-inbox/queries'
import { inboxCaughtUp } from '../mexerica/personal-inbox/view'
import { HeldMessageCard } from '../mexerica/held-messages/HeldMessageCard'
import { InboxHeldMessages } from '../mexerica/held-messages/HeldMessages'
import { useHeldMessages } from '../mexerica/held-messages/useHeldMessages'

import { AttentionItems } from './inbox/AttentionItems'
import { ChannelMentions } from './inbox/ChannelMentions'
import { DecisionCard } from './inbox/DecisionCard'
import { isToolApprovalRow, openQuestion, shownQuestions } from './inbox/inboxItems'
import {
  selectInboxQuestion,
  useDismissAllAsking,
  useInboxSearch,
  useInboxSelection,
} from './inbox/inboxSelection'
import { openListed } from './inbox/openListed'
import { useMentionList } from './inbox/useChannelMentions'
import { snoozeQuestion } from './inbox/dismissQuestion'
import { replyInInbox } from './inbox/useInbox'
import { ToolApprovalCard } from './inbox/ToolApprovalCard'
import { useInboxQuestionList } from './inbox/useInboxQuestions'

import type { InboxQuestion } from './inbox/inboxItems'
import type { InboxReply } from './inbox/useInbox'

type Props = {
  teamId: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  onOpenConversation: (sessionId: string) => void
}

/**
 * Messages held for looking like a planted order, teammates asking to use the viewer's own
 * computer, channel @mentions, and Tasks that failed or routines that were paused,
 * above one open question at a time, the one the sidebar's Inbox list opens:
 * only the matches of the search above that list.
 * Answering or dismissing it opens the next and wakes the agent that asked at once.
 * Snooze sets it aside until a time. ↑ ↓ move between them. Who asked opens from the question's source line, where the sidebar lists it.
 */
export function InboxView({ teamId, refreshKey, onCount, onLoading, onOpenConversation }: Props) {
  const { isActive } = useWorkspaceTab()
  const asking = useDismissAllAsking(teamId)
  // Keys rest while the sidebar's "Dismiss all" asks first.
  const keys = isActive && !asking
  const { query, rows: all } = useInboxQuestionList(teamId, refreshKey)
  const selected = useInboxSelection(teamId)
  // An invite is only announced, never listed.
  const mentionList = useMentionList(teamId)
  const mentions = mentionList.data?.filter((mention) => !mention.invited) ?? []
  const feedback = useDriveRequests(teamId)
  const attention = useAttention(teamId)
  const messages = useHeldMessages(teamId)
  const personal = usePersonalInbox(teamId)
  const held = waitingMessages(messages)
  const history = messages.filter((message) => message.state === 'read')
  const failed = [query, mentionList, feedback.query].filter(
    (read) => read.isError || read.isPaused,
  )
  const loading = !failed.length && (query.isPending || mentionList.isPending)
  const search = useInboxSearch(teamId)
  const rows = all ? shownQuestions(all, search) : undefined
  const open = rows ? openQuestion(rows, selected) : undefined
  const openId = open?.request.id
  const at = open && rows ? rows.indexOf(open) : -1

  // What opens stays open: a question listed later never takes its place.
  useEffect(() => {
    if (openId) selectInboxQuestion(teamId, openId)
  }, [teamId, openId])
  useEffect(() => onLoading?.(loading), [loading, onLoading])
  useEffect(() => onCount?.(all?.length ?? 0), [all?.length, onCount])

  const move = useCallback(
    (row: InboxQuestion | undefined) => {
      if (row) selectInboxQuestion(teamId, row.request.id)
    },
    [teamId],
  )

  // ↑ and ↓ open the question above or below, unless a field has the caret.
  useEffect(() => {
    if (!keys || !rows) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null

      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? ''))
        return
      if (readsApprovalDetails(target)) return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const index = at + (event.key === 'ArrowDown' ? 1 : -1)
      const next = index >= 0 ? rows.at(index) : undefined

      if (!next) return
      event.preventDefault()
      move(next)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keys, rows, at, move])

  const answer = (row: InboxQuestion, reply: InboxReply) => {
    // The answered question leaves the list, and the one that takes its place opens: the rest of a
    // double click, still over its options, is no answer to it.
    onlyThisPress()
    const dismissed = 'dismissed' in reply

    move(rows?.at(at + 1) ?? rows?.at(at - 1))
    replyInInbox(
      teamId,
      row.conversation.sessionId,
      row.request.id,
      'dismissed' in reply ? reply : atRevision(reply, row.request),
      (reason) =>
        toast.error(
          dismissed ? t('Could not dismiss question') : t('Could not send your answer'),
          reason,
        ),
      () => {
        if (
          'suggestedFrom' in reply &&
          reply.suggestedFrom &&
          !requestPeriodConfirmation(reply.suggestedFrom)
        )
          toast.success(
            t('Berga answered: {answer}', {
              answer: reply.choices?.join(', ') ?? reply.text ?? '',
            }),
          )
      },
    )
  }

  const caughtUp =
    !feedback.items.length &&
    !feedback.query.isLoading &&
    !failed.length &&
    !loading &&
    all?.length === 0 &&
    mentions.length === 0 &&
    !attention.items?.length &&
    held.length === 0 &&
    !personal.isError &&
    inboxCaughtUp(personal.data)

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet">
      <div className="mx-auto flex w-full max-w-[790px] items-center gap-2 px-4 pt-6 text-[13px] text-secondary @lg:px-7">
        <Inbox aria-hidden className="size-4" />
        {t('Inbox')}
      </div>
      <div
        className={`mx-auto w-full max-w-[790px] overflow-y-auto px-4 @lg:px-7 ${open ? 'max-h-[40%] shrink-0' : 'min-h-0'}`}
      >
        {failed.length > 0 ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 py-3 text-sm text-secondary"
          >
            {failed.some((read) => read.isPaused) ? t('Offline') : t('Could not load the items')}
            <Button
              size="sm"
              variant="secondary"
              disabled={failed.some((read) => read.isFetching)}
              onClick={() => {
                for (const read of failed) void read.refetch()
              }}
            >
              {t('Retry')}
            </Button>
          </div>
        ) : loading ? (
          <p role="status" className="py-3 text-sm text-secondary">
            {t('Loading…')}
          </p>
        ) : null}
        {feedback.items.map((item) => (
          <ReviewRequest
            key={JSON.stringify([teamId, feedback.user, item.id])}
            teamId={teamId}
            user={feedback.user}
            item={item}
            onOpen={(sessionId) =>
              openListed(teamId, { sessionId, kind: 'channel' }, onOpenConversation)
            }
          />
        ))}
        <ChannelMentions
          mentions={mentions}
          onOpen={(sessionId) =>
            openListed(teamId, { sessionId, kind: 'channel' }, onOpenConversation)
          }
        />
        <PersonalInbox teamId={teamId} />
        <InboxHeldMessages
          teamId={teamId}
          messages={held}
          onOpen={(sessionId) => openListed(teamId, { sessionId }, onOpenConversation)}
        />
        <AttentionItems
          teamId={teamId}
          items={attention.items ?? []}
          onOpen={(sessionId) => openListed(teamId, { sessionId }, onOpenConversation)}
          onDismiss={attention.dismiss}
        />
        {history.length > 0 && (
          <details className="mt-3 text-[13px] text-secondary">
            <summary className="cursor-pointer rounded-md py-2 hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus">
              <History aria-hidden className="mx-2 inline size-4" />
              {t('History')} · {history.length}
            </summary>
            {history.map((message) => (
              <HeldMessageCard key={message.id} message={message} teamId={teamId} />
            ))}
          </details>
        )}
      </div>
      {!failed.length && search && !rows?.length && !!all?.length && (
        <p role="status" className="p-6 text-center text-sm text-secondary">
          {t('No results')}
        </p>
      )}
      {caughtUp && (
        <EmptyState
          icon={Inbox}
          title={t("You're all caught up")}
          description={t(
            'When a Bot or task needs you to decide something, it shows up here. Answer it there and it leaves the Inbox.',
          )}
        />
      )}
      {open && isToolApprovalRow(open) && (
        <ToolApprovalCard
          key={open.request.id}
          teamId={teamId}
          row={open}
          onOpenSource={(source) => openListed(teamId, source, onOpenConversation)}
        />
      )}
      {open && !isToolApprovalRow(open) && (
        <DecisionCard
          key={open.request.id}
          teamId={teamId}
          conversation={open.conversation}
          bot={open.bot}
          request={open.request}
          keys={keys}
          onAnswer={(reply) => answer(open, reply)}
          onSnooze={(until) => {
            // The snoozed question leaves the list, and its neighbour opens, as after an answer.
            move(rows?.at(at + 1) ?? rows?.at(at - 1))
            void snoozeQuestion(teamId, open.conversation.sessionId, open.request.id, until)
          }}
          onDismiss={(reason) => answer(open, { dismissed: true, reason: reason || undefined })}
          onOpenSource={(source) => openListed(teamId, source, onOpenConversation)}
        />
      )}
    </div>
  )
}
