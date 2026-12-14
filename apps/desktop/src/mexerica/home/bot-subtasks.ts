import { BOTS_SECTION } from '../../components/sidebar/chat-sections.ts'

import type { Section } from '../../components/sidebar/types'

export function botSubtasksOf(sections: Section[]) {
  const bots = sections.find((section) => section.title === BOTS_SECTION)

  return (
    bots?.items.filter((item) => item.botNested && item.task && !item.channel && !item.bot) ?? []
  )
}
