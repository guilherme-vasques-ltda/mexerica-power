import { z } from 'zod'

export const MAX_SECTIONS = 50
export const MAX_SECTION_NAME = 40
export const MAX_BOTS_PER_SECTION = 500
export const MAX_SESSION_ID = 64
/** A full layout of names and ids fits well under this; anything larger is refused unread. */
export const MAX_SECTIONS_BODY_BYTES = 256 * 1024

export type BotSection = {
  id: string
  name: string
  collapsed: boolean
  sessionIds: string[]
}

const sectionSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u),
  name: z.string().trim().min(1).max(MAX_SECTION_NAME),
  collapsed: z.boolean().default(false),
  sessionIds: z.array(z.string().trim().min(1).max(MAX_SESSION_ID)).max(MAX_BOTS_PER_SECTION),
})

/** Two names that read the same to a person are the same name. */
export const sectionNameKey = (name: string) =>
  name.normalize('NFKC').trim().toLocaleLowerCase('und')

export const replaceSectionsSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    sections: z.array(sectionSchema).max(MAX_SECTIONS),
  })
  .superRefine(({ sections }, ctx) => {
    const ids = new Set<string>()
    const names = new Set<string>()
    const bots = new Set<string>()

    sections.forEach((section, index) => {
      const name = sectionNameKey(section.name)

      if (ids.has(section.id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Section ids must be unique',
          path: ['sections', index, 'id'],
        })
      }
      if (names.has(name)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Section names must be unique',
          path: ['sections', index, 'name'],
        })
      }
      ids.add(section.id)
      names.add(name)
      section.sessionIds.forEach((sessionId, at) => {
        if (bots.has(sessionId)) {
          ctx.addIssue({
            code: 'custom',
            message: 'A Bot belongs to one section at most',
            path: ['sections', index, 'sessionIds', at],
          })
        }
        bots.add(sessionId)
      })
    })
  })

export function serializeSections(
  doc: { sections: BotSection[]; revision: number; updatedAt: Date } | null,
) {
  return {
    sections: doc?.sections ?? [],
    revision: doc?.revision ?? 0,
    updatedAt: doc?.updatedAt.toISOString() ?? null,
  }
}
