import { Archive, ArchiveRestore, Loader2 } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'

import { useSentinelAutoLoad } from '../components/agent/panel/historyPageHooks'
import { HistoryConversationRow } from '../components/agent/panel/historyRows'
import { EmptyState } from '../components/EmptyState'
import { GroupLabel } from '../components/session-search/searchResultParts'
import { onBotsPage } from '../components/sidebar/chat-item'
import { Button } from '../components/ui/button'
import { t } from '../i18n'
import { isBotRow } from '../lib/agentAvatarChoices'
import { BotDeletions } from '../mexerica/archived-chats/BotDeletions'
import { DeleteBotDialog } from '../mexerica/archived-chats/DeleteBotDialog'
import { useBotDeletions } from '../mexerica/archived-chats/useBotDeletions'
import { size } from '../mexerica/files/labels'

import { archivedAtLabel, knownSubtotal } from './archived-chats/archivedChatsList'
import { useArchivedChats } from './archived-chats/useArchivedChats'
import { LoadFailed } from './settings/shared'

import type { AgentConversation } from '../api'

type Props = {
  teamId: string
  userId: string
  filter: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  onOpenConversation: (sessionId: string) => void
}

export function ArchivedChatsView({
  teamId,
  userId,
  filter,
  refreshKey,
  onCount,
  onLoading,
  onOpenConversation,
}: Props) {
  const {
    rows: listed,
    loading,
    failed,
    reload,
    loadingMore,
    hasMore,
    pageFailed,
    search,
    restoring,
    loadMore,
    unarchive,
  } = useArchivedChats({ teamId, userId, filter, refreshKey, onLoading, includeStorage: true })
  const { enabled: canDelete, deletions } = useBotDeletions(teamId, userId)
  const [deleting, setDeleting] = useState<AgentConversation | null>(null)
  const rows = listed.filter(
    ({ conversation }) => !deletions.some(({ id }) => id === conversation.sessionId),
  )
  const { scrollRef, sentinelRef } = useSentinelAutoLoad(hasMore && !pageFailed, loadMore)
  const subtotal = knownSubtotal(rows)
  const groups = [
    [t('Bots'), rows.filter(({ conversation }) => onBotsPage(conversation))],
    [t('Tasks'), rows.filter(({ conversation }) => !onBotsPage(conversation))],
  ] as const

  useEffect(() => {
    onCount?.(rows.length)
  }, [rows.length, onCount])

  if (!loading && failed && rows.length === 0)
    return (
      <div className="mx-auto w-full max-w-[820px] px-9 pt-6">
        <LoadFailed message={t('Couldn’t load archived Bots and tasks.')} onRetry={reload} />
      </div>
    )
  if (!loading && rows.length === 0 && !search && deletions.length === 0) {
    return (
      <EmptyState
        icon={Archive}
        title={t('No archived Bots or tasks')}
        description={t(
          'Bots and tasks you archive, and those left idle for a week, are kept here. Unarchive one to put it back.',
        )}
      />
    )
  }

  return (
    <div className="flex-1 min-h-0 overflow-hidden selectable">
      <div
        ref={scrollRef}
        className="h-full min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin px-6 pt-4"
      >
        <div className="mx-auto w-full max-w-[820px] sketch-line-h pt-px">
          {deletions.length > 0 && <BotDeletions deletions={deletions} />}
          {rows.length === 0 && (loading || search) && (
            <div className="px-3 py-4 text-[12.5px] text-tertiary">
              {loading ? t('Loading…') : t('No archived Bots or tasks match your search.')}
            </div>
          )}
          {rows.length > 0 && (
            <section className="mb-4 px-3 py-2 text-[13px]" aria-label={t('Storage')}>
              <h3 className="text-[14px] font-semibold">
                {subtotal === undefined
                  ? t('Storage unavailable')
                  : t('Known subtotal for listed items: {size}', { size: size(subtotal) })}
              </h3>
              <p className="mt-1 text-secondary">
                {t(
                  'Only files recorded in your Bots’ private storage count. Tasks and shared items aren’t measured.',
                )}
              </p>
              <p className="mt-1 text-tertiary">
                {canDelete
                  ? t(
                      'Only your own Bots can be deleted. Tasks and shared items can be unarchived.',
                    )
                  : t('Deleting archived items isn’t available.')}
              </p>
            </section>
          )}
          {groups.map(([label, group]) =>
            group.length > 0 ? (
              <Fragment key={label}>
                <GroupLabel text={label} />
                {group.map(({ conversation, usage }) => (
                  <HistoryConversationRow
                    key={conversation.sessionId}
                    conversation={conversation}
                    opening={false}
                    className="sketch-divider-bottom flex-wrap"
                    titleClassName="text-[13px]"
                    timeClassName="mt-1"
                    avatarSize={28}
                    onOpenConversation={onOpenConversation}
                    trailing={
                      <div className="mx-3 flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
                        <div className="text-[12px] text-tertiary">
                          <div>{archivedAtLabel(conversation.archivedAt)}</div>
                          <div className="tabular-nums">
                            {usage
                              ? usage.partial
                                ? t('Partial: {size}', { size: size(usage.bytes) })
                                : size(usage.bytes)
                              : t('Storage unavailable')}
                          </div>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={restoring}
                          onClick={() => unarchive(conversation)}
                        >
                          <ArchiveRestore className="h-3.5 w-3.5" strokeWidth={1.8} />
                          {conversation.kind === 'channel'
                            ? t('Unarchive')
                            : conversation.avatar
                              ? t('Unarchive Bot')
                              : t('Unarchive Task')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={
                            !canDelete ||
                            restoring ||
                            !isBotRow(conversation) ||
                            conversation.owner?.id !== userId
                          }
                          onClick={() => setDeleting(conversation)}
                        >
                          {t('Delete…')}
                        </Button>
                      </div>
                    }
                  />
                ))}
              </Fragment>
            ) : null,
          )}
          {pageFailed ? (
            <div className="flex justify-center py-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {t('Retry')}
              </Button>
            </div>
          ) : (
            hasMore && (
              <div ref={sentinelRef} className="flex items-center justify-center py-3">
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
              </div>
            )
          )}
        </div>
      </div>
      {deleting && (
        <DeleteBotDialog
          teamId={teamId}
          userId={userId}
          sessionId={deleting.sessionId}
          title={deleting.title}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}
