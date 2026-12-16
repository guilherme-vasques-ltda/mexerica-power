import { Check } from 'lucide-react'
import { createElement } from 'react'

import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { announce } from '../a11y/announce'

import { MAX_SECTIONS, rowSessionId, sectionOf } from './sections'
import { openSessionDialog } from './sessionDialogs'
import { homeKeys } from './queries'
import { sectionsSync } from './useBotSections'

import type { ContextMenuItem } from '../../components/ContextMenu'
import type { Item } from '../../components/sidebar/types'
import type { BotSectionsSnapshot } from './sections'

const here = createElement(Check, { className: 'size-3.5', strokeWidth: 2.4 })

/**
 * "Move to" in a Bot's menu: each Session, "No session" and a new Session with the Bot in it. It
 * does what dragging the row does, without dragging. Nothing when Sessions are off, and for a row
 * that is no Bot of its own (a Task a Bot opened). It reads what the Bots list already holds, so
 * a menu opened on a row has what that list shows. A pinned Bot is out of the list, so
 * picking a Session or "No session" for it unpins it first, as dragging it there does.
 */
export function moveToItems(
  teamId: string,
  userId: string,
  item: Item,
  favoriteMatch?: (item: Item) => unknown,
  toggleFavorite?: (item: Item) => void,
): ContextMenuItem[] {
  const announced = queryClient.getQueryData<boolean>(homeKeys.capabilities(teamId, userId))
  const read = queryClient.getQueryData<BotSectionsSnapshot>(homeKeys.sections(teamId, userId))
  const sessionId = rowSessionId(item)

  if (
    announced !== true ||
    !read ||
    !sessionId ||
    !(item.bot || item.channel) ||
    item.task ||
    item.botNested
  )
    return []
  const { sections } = read
  const edit = sectionsSync(teamId, userId).edit
  const beforeMove = () => {
    if (favoriteMatch?.(item)) toggleFavorite?.(item)
  }
  const current = sectionOf(sessionId, sections)?.id ?? null
  // The row moves where a sighted person sees it; a screen reader hears it once it is saved.
  const move = (sectionId: string | null, place: string) => {
    beforeMove()
    void edit({ kind: 'move', sessionId, sectionId }).then(() => {
      const now = queryClient.getQueryData<BotSectionsSnapshot>(homeKeys.sections(teamId, userId))

      if (now && (sectionOf(sessionId, now.sections)?.id ?? null) === sectionId)
        announce(t('{bot} moved to {place}', { bot: item.label, place }))
    })
  }

  return [
    { key: 'move-to', header: true, label: t('Move to') },
    ...sections.map((section) => ({
      key: `move-to:${section.id}`,
      label: section.name,
      hint: current === section.id ? here : undefined,
      onSelect: () => move(section.id, section.name),
    })),
    {
      key: 'move-to:none',
      label: t('No session'),
      hint: current === null ? here : undefined,
      onSelect: () => move(null, t('No session')),
    },
    ...(sections.length < MAX_SECTIONS
      ? [
          {
            key: 'move-to:new',
            label: t('New Session…'),
            onSelect: () => openSessionDialog({ kind: 'create', teamId, withSessionId: sessionId }),
          },
        ]
      : []),
    { key: 'move-to:end', separator: true as const },
  ]
}
