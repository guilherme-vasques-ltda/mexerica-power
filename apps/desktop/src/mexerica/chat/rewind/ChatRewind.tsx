// Rewinding the owner's 1:1 chat with a Bot (MEP-1787): the same action, confirmation and Undo as in
// a Job, where a chat keeps what can be done with a post, its menu.
import { History } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { TIMELINE_CHANGED_EVENT } from '../../../components/agent/panel/timelineEvents'
import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { t } from '../../../i18n'

import { RewindContext, useRewindTarget } from './context'
import { rewindTo } from './rewind'
import { RewindNotice } from './RewindNotice'

import type { RewindFields } from '../../../../shared/mexerica/rewind'
import type { ContextMenuItem } from '../../../components/ContextMenu'
import type { ReactNode } from 'react'

export function ChatRewindScope({
  teamId,
  channelId,
  chat,
  busy,
  onChanged,
  children,
}: {
  teamId: string
  channelId: string
  chat: RewindFields & { readOnly?: boolean; messages: readonly { id: string }[] }
  /** The Bot is working, here or in another chat: the server refuses until it ends. */
  busy: boolean
  onChanged: () => void
  children: ReactNode
}) {
  const { canRewind, rewinds, readOnly } = chat
  const lastMessageId = chat.messages.at(-1)?.id
  const target = useMemo(
    () =>
      canRewind && !readOnly
        ? { teamId, sessionId: channelId, rewinds, busy, lastMessageId }
        : null,
    [canRewind, readOnly, teamId, channelId, rewinds, busy, lastMessageId],
  )

  useEffect(() => {
    const changed = (event: Event) => {
      if ((event as CustomEvent<string>).detail === channelId) onChanged()
    }

    window.addEventListener(TIMELINE_CHANGED_EVENT, changed)

    return () => window.removeEventListener(TIMELINE_CHANGED_EVENT, changed)
  }, [channelId, onChanged])

  return <RewindContext.Provider value={target}>{children}</RewindContext.Provider>
}

/** "Rewind to here" for the menu of one of the Bot's earlier posts, and the confirmation it opens. */
export function useChatRewind() {
  const target = useRewindTarget()
  const [asking, setAsking] = useState<string | null>(null)
  const itemsFor = (messageId: string, ofBot: boolean): ContextMenuItem[] =>
    target && ofBot && target.lastMessageId !== messageId
      ? [
          {
            key: 'rewind',
            label: t('Rewind to here'),
            icon: History,
            disabled: target.busy,
            onSelect: () => setAsking(messageId),
          },
        ]
      : []
  const dialog = target && (
    <AppAlertDialog
      open={asking !== null}
      title={t('Rewind to this reply?')}
      description={t(
        'The messages after this reply leave this chat, and the Bot no longer receives them. What was said in group chats, files, memories and Jobs stay as they are. You can undo this.',
      )}
      icon={<History className="h-4 w-4" />}
      confirmLabel={t('Rewind')}
      onConfirm={() => (asking ? rewindTo(target, asking) : undefined)}
      onClose={() => setAsking(null)}
    />
  )

  return { itemsFor, dialog }
}

/** The mark under a post, in line with its bubble. */
export function ChatRewindNotice({ messageId }: { messageId: string }) {
  return (
    <div className="pl-[43px] empty:hidden">
      <RewindNotice messageId={messageId} />
    </div>
  )
}
