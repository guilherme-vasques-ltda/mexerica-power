// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Item, Section } from './types'

export function unreadSidebarItems(
  sections: Section[],
  page: 0 | 1,
  keep?: (item: Item) => boolean,
): Item[] {
  const items = new Map<string, Item>()

  for (const section of sections) {
    if (section.title !== (page === 0 ? 'Channels' : 'Tasks')) continue
    for (const item of section.items) {
      const eligible =
        page === 0 ? (item.channel || item.bot) && !item.botNested : item.task && !item.bot

      if (
        eligible &&
        !items.has(item.key) &&
        ((item.unread && item.dot !== 'waiting') || keep?.(item))
      )
        items.set(item.key, item)
    }
  }

  return [...items.values()]
}

/** Count unread tasks, independently of the temporary attention state of an open task. */
export function countUnreadTasks(sections: Section[]): number {
  return unreadSidebarItems(sections, 1).length
}
