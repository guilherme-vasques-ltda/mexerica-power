import { z } from 'zod'

export const capyId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u)
export const capyRevision = z.string().regex(/^[a-f0-9]{64}$/u)
export const capyEvent = z.string().regex(/^[\w-]{13,26}$/u)
export const capyCursor = z.string().regex(/^\d{1,15}:[A-Za-z0-9_-]{1,100}$/u)
export const capySubagentCursor = z.string().regex(/^[ -~]{1,200}$/u)

const status = z.enum(['working', 'waiting', 'idle', 'failed', 'archived'])

export const thread = z.object({
  id: capyId,
  projectId: capyId.nullable(),
  status,
  archived: z.boolean(),
})
// Who has to act. A shape this server does not know is dropped, never a failed read.
const attention = {
  needsYou: z.boolean().optional().catch(undefined),
  crewNeedsYou: z.number().int().nonnegative().optional().catch(undefined),
  ask: z
    .object({
      kind: z
        .enum(['conversation', 'environment', 'mcp', 'credits', 'desktop', 'feedback', 'terminal'])
        .optional()
        .catch(undefined),
      text: z.string().nullish().catch(undefined),
    })
    .optional()
    .catch(undefined),
}

export const captain = thread.extend({
  ...attention,
  name: z.string(),
  description: z.string().nullish(),
  // Only the face is read; a shape this server does not know leaves the Capy mark.
  avatar: z
    .object({ kind: z.string(), value: z.string(), background: z.string().nullish() })
    .nullish()
    .catch(undefined),
})
/** Capy's preset art has no public address, so only an emoji face can be drawn. */
export function captainFace(avatar: z.infer<typeof captain>['avatar']) {
  if (avatar?.kind !== 'emoji' || !avatar.value || avatar.value.length > 16) return {}
  const { value: emoji, background } = avatar

  return {
    face: { emoji, ...(background && /^#[\da-f]{6}$/iu.test(background) && { background }) },
  }
}
export const captainPage = z.object({
  items: z.array(captain).max(100),
  cursor: capyCursor.nullable(),
})
export const crewThread = thread.extend({
  ...attention,
  title: z.string().nullable(),
  captain: z.object({ jamId: capyId }).optional(),
})
export const child = z.object({
  id: capyId,
  threadId: capyId,
  projectId: capyId.nullable(),
  subagentPath: z.string().regex(/^\d{1,3}(?:\.\d{1,3}){0,8}$/u),
  status: status.or(z.literal('done')),
  title: z.string().nullable(),
  archived: z.boolean(),
})
export const message = z.object({
  id: capyId,
  source: z.string(),
  sender: z.unknown().optional(),
  text: z.string(),
  // The sender's own key for a send; a shape we do not issue is dropped, never a failed read.
  clientKey: z
    .string()
    .regex(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu)
    .optional()
    .catch(undefined),
  // Read only when the app asks for files, and each entry on its own.
  attachments: z.unknown().optional(),
  references: z.unknown().optional(),
  createdAt: z.unknown().optional(),
})
