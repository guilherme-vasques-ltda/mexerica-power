import { History } from 'lucide-react'

import { parseMessageMetadata } from '../../../components/agent/panel/messageMetadata'
import { t } from '../../../i18n'
import { replyMarkItems } from '../../mark-unread/actions'

import { useRewindTarget } from './context'
import { RewindNotice } from './RewindNotice'

import type { AgentPersistedMessage } from '../../../api'
import type { ContextMenuItem } from '../../../components/ContextMenu'

type Post = Pick<AgentPersistedMessage, 'id' | 'metadata'>

/** The places a chat's post can hold: unread from it, or, on the Bot's earlier ones, rewound to it. */
export function usePostMarks(channelId: string, viewerId: string) {
  const target = useRewindTarget()

  return {
    menuItems: ({ id, metadata }: Post): ContextMenuItem[] => {
      const sender = parseMessageMetadata(metadata)?.sender
      const items = replyMarkItems(channelId, id, sender?.id === viewerId)
      const ask = target?.ask

      if (!ask || sender?.type !== 'agent' || target.lastMessageId === id) return items

      return [
        ...items,
        {
          key: 'rewind',
          label: t('Rewind to here'),
          icon: History,
          disabled: target.busy,
          onSelect: () => ask(id),
        },
      ]
    },
    /** What was set aside after a post, in line with its bubble. */
    notice: (messageId: string) => (
      <div className="pl-[43px] empty:hidden">
        <RewindNotice messageId={messageId} />
      </div>
    ),
  }
}
