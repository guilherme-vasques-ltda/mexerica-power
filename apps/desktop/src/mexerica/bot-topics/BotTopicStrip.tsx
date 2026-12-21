// The strip over a Bot's chat (MEP-1539): the Bot's main conversation, its blank topics and the
// + that opens a new one. Each is its own conversation, so moving between them never stops a
// reply or touches a draft; nothing is copied from one to another.
import clsx from 'clsx'
import { LoaderCircle, Plus } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { botOrigin, rememberBotOrigin } from './topicOf'
import {
  findBotMainChat,
  mayHaveTopics,
  topicTitle,
  useBotTopics,
  useCreateBotTopic,
} from './topics'

import type { ReactNode } from 'react'

const ITEM = clsx(
  'inline-flex h-7 min-w-0 max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2',
  'text-[13px] font-medium outline-none transition-colors duration-150 ease-out motion-reduce:transition-none',
  'focus-visible:ring-1 focus-visible:ring-line-focus',
)

function StripItem({
  current,
  label,
  onClick,
  children,
}: {
  current: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip
      content={label}
      trigger={
        <button
          type="button"
          aria-current={current ? 'page' : undefined}
          onClick={current ? undefined : onClick}
          className={clsx(
            ITEM,
            current
              ? 'bg-state-selected text-primary'
              : 'text-secondary hover:bg-state-hover hover:text-primary',
          )}
        />
      }
    >
      {children}
    </Tooltip>
  )
}

export function BotTopicStrip({
  teamId,
  bot,
  botName,
  current,
  mainChatId,
  onOpen,
}: {
  teamId: string
  /** The Bot's session; undefined hides the strip, as for any chat that is not an own Bot's. */
  bot: string | undefined
  botName?: string
  /** The conversation on screen: the main chat or one of the topics. */
  current: string
  /** The Bot's main chat when it is the one on screen; found on demand from a topic. */
  mainChatId?: string
  onOpen: (sessionId: string) => void
}) {
  const listed = useAgentSessions(teamId).data
  const row = bot ? listed?.find((session) => session.sessionId === bot) : undefined
  const { supported, topics } = useBotTopics(teamId, mayHaveTopics(row) ? bot : undefined)
  const describedBy = useId()
  // Where the person is now; an answer that arrives after they moved on must not pull them back.
  const here = useRef<{ bot: string | undefined; current: string } | null>(null)

  useEffect(() => {
    here.current = { bot, current }
    if (bot && mainChatId) rememberBotOrigin(bot, mainChatId)

    return () => {
      here.current = null
    }
  }, [bot, current, mainChatId])

  const stillHere = (from: { bot: string; current: string }) =>
    here.current?.bot === from.bot && here.current.current === from.current

  const create = useCreateBotTopic(teamId, (made) => {
    if (!stillHere({ bot: made.bot, current: made.from })) return
    onOpen(made.sessionId)
    announce(t('Blank conversation opened'))
  })

  if (!bot || !supported) return null
  const name = [row?.title, botName].map((text) => text?.trim()).find(Boolean) ?? t('Bot')
  const onMain = current === mainChatId || !topics.some((topic) => topic.sessionId === current)

  const openMain = () => {
    const origin = mainChatId ?? botOrigin(bot)

    if (origin) return onOpen(origin)
    const from = { bot, current }

    void findBotMainChat(teamId, bot, listed).then(
      (chat) => {
        if (!stillHere(from)) return
        if (chat) onOpen(chat)
        else toast.error(t('Failed to open task'))
      },
      (error: unknown) => toast.apiError(t('Failed to open task'), error),
    )
  }

  return (
    <nav
      aria-label={t('Conversations with this Bot')}
      className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto px-3 scrollbar-none"
    >
      <StripItem current={onMain} label={`${name} · ${t('Main conversation')}`} onClick={openMain}>
        <AgentAvatar
          agentId={bot}
          avatar={row?.avatar}
          avatarBackground={row?.avatarBackground}
          size={18}
          showBadge={false}
        />
        <span className="truncate">{name}</span>
        <span className="sr-only">{t('Main conversation')}</span>
      </StripItem>
      {topics.map((topic, index) => {
        const title = topicTitle(topic, index)

        return (
          <StripItem
            key={topic.sessionId}
            current={topic.sessionId === current}
            label={title}
            onClick={() => onOpen(topic.sessionId)}
          >
            <span className="truncate">{title}</span>
          </StripItem>
        )
      })}
      <IconButton
        label={t('Start blank')}
        aria-describedby={describedBy}
        size="md"
        disabled={create.isPending}
        icon={
          create.isPending ? (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          ) : (
            <Plus />
          )
        }
        onClick={() =>
          create.mutate(
            { bot, from: current },
            {
              onError: (error) => toast.apiError(t('Could not open the blank conversation'), error),
            },
          )
        }
      />
      <span id={describedBy} className="sr-only">
        {t(
          'Opens an empty conversation with the same Bot and its instructions, without copying other conversations.',
        )}
      </span>
    </nav>
  )
}
