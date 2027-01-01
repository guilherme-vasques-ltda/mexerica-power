// Request shapes for the project Wiki routes.
import { z } from 'zod'

import { WIKI_LIMITS } from './schema'

const projectId = z.string().regex(/^[a-f0-9-]{36}$/u)
const revision = z.number().int().positive().safe()

export const wikiSettingsSchema = z
  .object({
    on: z.boolean().optional(),
    perDay: z.number().int().min(1).max(WIKI_LIMITS.perDay).nullable().optional(),
    runtimeId: z.string().max(512).nullable().optional(),
    model: z.string().max(256).nullable().optional(),
  })
  .strict()
export type WikiSettings = z.infer<typeof wikiSettingsSchema>

export const wikiBlockPatchSchema = z.union([
  z
    .object({
      expectedRevision: revision,
      text: z.string().trim().min(1).max(WIKI_LIMITS.text),
    })
    .strict(),
  z.object({ expectedRevision: revision, suggestion: z.enum(['accept', 'dismiss']) }).strict(),
])
export type WikiBlockPatch = z.infer<typeof wikiBlockPatchSchema>

export const wikiParamSchema = z.object({ projectId })
export const wikiBlockParamSchema = z.object({
  projectId,
  blockId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u),
})
export const wikiVersionParamSchema = z.object({
  projectId,
  revision: z.coerce.number().int().positive().safe(),
})
export const wikiUndoSchema = z.object({ expectedRevision: revision }).strict()
