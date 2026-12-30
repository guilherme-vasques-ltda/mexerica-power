import { MAX_SECTIONS, MAX_SECTION_NAME, MAX_SESSION_ID } from './sections.ts'

import type { BotSection } from './sections.ts'

export const SECTION_ID = /^[\w-]{1,64}$/u

/** The renderer's groups cross IPC: only their known fields go on. */
export function checkedSections(value: unknown): BotSection[] {
  if (!Array.isArray(value) || value.length > MAX_SECTIONS) throw new Error('Invalid sections')

  return value.map((entry: unknown) => {
    const section = entry as Partial<BotSection> | null

    if (
      !section ||
      typeof section.id !== 'string' ||
      !SECTION_ID.test(section.id) ||
      typeof section.name !== 'string' ||
      section.name.length === 0 ||
      section.name.length > MAX_SECTION_NAME ||
      typeof section.collapsed !== 'boolean' ||
      !Array.isArray(section.sessionIds) ||
      section.sessionIds.length > 500 ||
      section.sessionIds.some(
        (id) => typeof id !== 'string' || id.length === 0 || id.length > MAX_SESSION_ID,
      )
    )
      throw new Error('Invalid sections')

    return {
      id: section.id,
      name: section.name,
      collapsed: section.collapsed,
      sessionIds: section.sessionIds,
    }
  })
}
