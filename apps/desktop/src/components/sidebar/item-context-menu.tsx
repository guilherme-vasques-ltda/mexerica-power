// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- one context menu for every sidebar item kind */
import {
  Archive,
  Bell,
  BellOff,
  Bot,
  Hash,
  Link2,
  LogOut,
  Pencil,
  SmilePlus,
  Pin,
  PinOff,
  Star,
  StarOff,
  Unlink,
} from 'lucide-react'

import { api } from '../../api'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { openChangeBotAvatar } from '../../lib/changeBotAvatar'
import { copyLinkWithFeedback } from '../../lib/copyLink'
import { moveToItems } from '../../mexerica/home/moveToItems'
import { rowMarkItems } from '../../mexerica/mark-unread/actions'
import { botProjectItems } from '../../mexerica/projects/botMenu'
import { downloadConversationItem } from '../../mexerica/save-conversation/download'
import { agentSessionUrl } from '../agent/sessionUrl'
import { lifecycleMenuItems } from '../../mexerica/conversation-lifecycle/sidebarLifecycleItems'
import { makeBot } from '../channels/botChannel'
import { ContextMenu } from '../ContextMenu'
import { toast } from '../ui/toast'

import { groupPhotoMenuItems } from './group-photo-change'
import { canBecomeBot } from './make-bot'

import type { Item, ItemMenuRequest } from './types'
import type { SidebarFavorite } from '../../lib/sidebarFavorites'
import type { ConversationLifecycleChange } from '../../mexerica/conversation-lifecycle/contract'
import type { TaskCompletionMenu } from '../../mexerica/conversation-lifecycle/taskCompletion'

export function SidebarItemContextMenu({
  menu,
  teamId,
  onClose,
  canFavorite,
  favoriteMatch,
  toggleFavorite,
  archiveChat,
  confirmArchiveBot,
  confirmLeaveTask,
  confirmLeaveChat,
  unlinkChat,
  renameChat,
  changeGroupPhoto,
  lifecycleEnabled = false,
  onLifecycleState,
  onPickSnoozeTime,
  taskCompletion,
}: {
  menu: ItemMenuRequest
  teamId: string
  onClose: () => void
  canFavorite: (item: Item) => boolean
  favoriteMatch: (item: Item) => SidebarFavorite | undefined
  toggleFavorite: (item: Item) => void
  renameChat: (sessionId: string, title: string) => void
  archiveChat: (sessionId: string) => Promise<void>
  confirmArchiveBot: (sessionId: string) => void
  confirmLeaveChat: (sessionId: string) => void
  confirmLeaveTask: (sessionId: string) => void
  unlinkChat: (sessionId: string) => Promise<void>
  changeGroupPhoto: Parameters<typeof groupPhotoMenuItems>[2]
  /** The server announced lifecycle and the local switch is on. */
  lifecycleEnabled?: boolean
  onLifecycleState?: (sessionId: string, change: ConversationLifecycleChange) => void
  onPickSnoozeTime?: (sessionId: string) => void
  taskCompletion?: TaskCompletionMenu
}) {
  // A Bot's channel shares its pin controls with the Bot row.
  const channel = menu.item.channel === true
  // A Bot is a Bot in either section (its chat or itself); otherwise a Task or a group chat.
  const noun = menu.item.bot || menu.item.botChannelOf ? 'bot' : channel ? 'chat' : 'task'
  const pinLabels = {
    bot: [t('Pin Bot'), t('Unpin Bot')],
    chat: [t('Pin chat'), t('Unpin chat')],
    task: [t('Add to Favorites'), t('Remove from Favorites')],
  }
  const [pinLabel, unpinLabel] = pinLabels[noun]
  const sessionId = menu.item.key.slice('agent-session:'.length)
  // A Bot's chat row stands for the Bot: its ID, name and face are the Bot's.
  const botId = menu.item.botChannelOf ?? sessionId
  const viewerId = useCurrentUser()?.id ?? ''
  const moveTo = menu.fixed
    ? []
    : moveToItems(teamId, viewerId, menu.item, favoriteMatch, toggleFavorite)
  const project = botProjectItems(teamId, viewerId, menu.item)
  const lifecycle = lifecycleEnabled && menu.item.lifecycle ? menu.item.lifecycle : null
  const lifecycleItems = lifecycle
    ? lifecycleMenuItems({
        lifecycle,
        sessionId,
        onState: onLifecycleState,
        onPickSnoozeTime,
        ...(noun === 'task' ? taskCompletion : undefined),
      })
    : []

  return (
    <ContextMenu
      x={menu.x}
      y={menu.y}
      onClose={onClose}
      items={[
        ...(canFavorite(menu.item)
          ? [
              favoriteMatch(menu.item)
                ? {
                    key: 'unfavorite',
                    label: unpinLabel,
                    icon: noun === 'task' ? StarOff : PinOff,
                    onSelect: () => toggleFavorite(menu.item),
                  }
                : {
                    key: 'favorite',
                    label: pinLabel,
                    icon: noun === 'task' ? Star : Pin,
                    onSelect: () => toggleFavorite(menu.item),
                  },
            ]
          : []),
        ...moveTo,
        ...project,
        ...(menu.item.key.startsWith('agent-session:')
          ? [
              {
                key: 'copy-link',
                label: t('Copy link'),
                icon: Link2,
                onSelect: () => copy(agentSessionUrl(teamId, sessionId), 'Link'),
              },
              {
                key: 'copy-session-id',
                label: COPY_ID[noun](),
                icon: Hash,
                onSelect: () => copy(botId, noun),
              },
              downloadConversationItem(teamId, sessionId),
              ...rowMarkItems(sessionId),
              ...(menu.item.readOnlyChat
                ? []
                : [
                    {
                      key: 'rename',
                      label: RENAME[noun](),
                      icon: Pencil,
                      // A Bot's chat is named after the Bot, so its Rename names the Bot.
                      onSelect: () => renameChat(botId, menu.item.label),
                    },
                    // A Bot's chat wears the Bot's face, so its row changes the Bot's.
                    ...(noun === 'bot'
                      ? [
                          {
                            key: 'change-avatar',
                            label: t('Change avatar'),
                            icon: SmilePlus,
                            onSelect: () =>
                              openChangeBotAvatar({ teamId, botId, title: menu.item.label }),
                          },
                        ]
                      : []),
                    ...(noun === 'chat'
                      ? groupPhotoMenuItems(menu.item, sessionId, changeGroupPhoto)
                      : []),
                  ]),
              ...(menu.item.parentKey && !menu.item.readOnlyChat
                ? [
                    {
                      key: 'unlink',
                      label: t('Unlink from parent'),
                      icon: Unlink,
                      onSelect: () => unlinkChat(menu.item.key.slice('agent-session:'.length)),
                    },
                  ]
                : []),
            ]
          : []),
        ...(menu.item.key.startsWith('agent-session:') && menu.item.watching !== undefined
          ? [
              {
                key: 'watch',
                label: channel
                  ? menu.item.watching
                    ? t('Unwatch chat')
                    : t('Watch chat')
                  : menu.item.watching
                    ? noun === 'bot'
                      ? t('Unwatch Bot')
                      : t('Unwatch task')
                    : noun === 'bot'
                      ? t('Watch Bot')
                      : t('Watch task'),
                icon: menu.item.watching ? BellOff : Bell,
                onSelect: () => watchChat(menu.item, teamId),
              },
            ]
          : []),
        // A Task becomes a Bot from its row too, as from its session's menu; a sub-task does not.
        ...(canBecomeBot(menu.item)
          ? [
              {
                key: 'make-bot',
                label: t('Make this a Bot'),
                icon: Bot,
                onSelect: () => void makeBot(teamId, sessionId),
              },
            ]
          : []),
        // A group chat is left, by its owner too; it outlives whoever leaves it.
        ...(noun === 'chat'
          ? [
              {
                key: 'leave',
                label: t('Leave chat'),
                icon: LogOut,
                onSelect: () => confirmLeaveChat(sessionId),
              },
            ]
          : []),
        // So is someone else's Task; leaving may cost access, so it asks first.
        ...(noun === 'task' && menu.item.leavable
          ? [
              {
                key: 'leave',
                label: t('Leave task'),
                icon: LogOut,
                onSelect: () => confirmLeaveTask(sessionId),
              },
            ]
          : []),
        ...lifecycleItems,
        ...(noun !== 'chat' &&
        menu.item.key.startsWith('agent-session:') &&
        // Someone else's Task is archived for you alone.
        (!menu.item.readOnlyChat || menu.item.managedChat || menu.item.leavable)
          ? [
              {
                key: 'archive',
                label: ARCHIVE[noun](),
                icon: Archive,
                // A Bot goes with its chat; the server archives both. Its Task row
                // reads as a Task, so it asks first.
                onSelect: () =>
                  menu.item.task && menu.item.bot
                    ? confirmArchiveBot(sessionId)
                    : void archiveChat(sessionId),
              },
            ]
          : []),
      ]}
    />
  )
}

// The sidebar's poll picks the new state up; nothing to refresh by hand.
function watchChat(item: Item, teamId: string) {
  const watching = !item.watching

  api
    .agentSetConversationWatched(item.key.slice('agent-session:'.length), watching, teamId)
    .catch((err: unknown) => {
      const bot = Boolean(item.bot || item.botChannelOf)

      toast.apiError(
        item.channel
          ? t('Could not change this setting')
          : bot
            ? watching
              ? t('Could not watch Bot')
              : t('Could not unwatch Bot')
            : watching
              ? t('Could not watch task')
              : t('Could not unwatch task'),
        err,
        { fallback: t('Check your connection and try again.') },
      )
    })
}

const COPY_ID = {
  task: () => t('Copy task ID'),
  bot: () => t('Copy Bot ID'),
  chat: () => t('Copy chat ID'),
}
const RENAME = {
  task: () => t('Rename task'),
  bot: () => t('Edit Bot'),
  chat: () => t('Rename chat'),
}
const ARCHIVE = {
  task: () => t('Archive Task'),
  bot: () => t('Archive Bot'),
}
const COPIED = {
  Link: () => t('Link copied'),
  task: () => t('Task ID copied'),
  bot: () => t('Bot ID copied'),
  chat: () => t('Chat ID copied'),
}

function copy(value: string, what: keyof typeof COPIED) {
  void copyLinkWithFeedback(value, (text) => navigator.clipboard.writeText(text), {
    onSuccess: () =>
      toast.success(COPIED[what](), undefined, {
        timeoutMs: 1200,
        dedupe: false,
      }),
    onError: () =>
      toast.error(
        what === 'Link'
          ? t('Could not copy link')
          : what === 'chat'
            ? t('Could not copy chat ID')
            : what === 'bot'
              ? t('Could not copy Bot ID')
              : t('Could not copy task ID'),
        t('Clipboard was blocked.'),
      ),
  })
}
