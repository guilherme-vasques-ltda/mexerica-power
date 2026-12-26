// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MessagesSquare } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { chatTime } from '../../components/sidebar/chat-preview'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useClockPresentation } from '../../mexerica/clock-format/preference'

import type { AgentConversation } from '../../api/agent-types'
import type { ReactNode } from 'react'

export function InboxAuthor({
  conversation,
  askedAt,
  updatedAt,
  onOpen,
  children,
}: {
  conversation: AgentConversation
  askedAt: string
  updatedAt?: string
  onOpen: () => void
  children?: ReactNode
}) {
  useClockPresentation()

  return (
    <header className="mb-3 flex flex-wrap items-center gap-2.5 border-b border-line-control pb-4">
      <button
        type="button"
        onClick={onOpen}
        className="group flex min-w-0 basis-44 grow items-center gap-2.5 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <AgentAvatar
          agentId={conversation.sessionId}
          avatar={conversation.avatar}
          provider={conversation.agentRuntime}
          runtimeId={conversation.runtimeId}
          size={43}
          showBadge={false}
        />
        <span className="min-w-0">
          <bdi className="block truncate text-[15px] font-semibold text-primary group-hover:underline">
            {conversation.title || t('Untitled task')}
          </bdi>
          <span className="flex flex-wrap gap-x-2 text-[12.5px] text-secondary">
            {t('Needs you')}
            <time dateTime={askedAt}>{chatTime(askedAt)}</time>
            {updatedAt && (
              <time dateTime={updatedAt}>
                {t('Edited {time}', { time: chatTime(updatedAt) ?? '' })}
              </time>
            )}
          </span>
        </span>
      </button>
      {children}
      <Button variant="ghost" size="sm" onClick={onOpen}>
        <MessagesSquare aria-hidden className="size-4" />
        {t('Open conversation')}
      </Button>
    </header>
  )
}
