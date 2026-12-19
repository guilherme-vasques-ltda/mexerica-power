import { z } from 'zod'

export const postId = z.string().uuid()
export const base = z.object({ accountId: z.string().max(64).optional() })
export const createArgs = base
  .extend({
    idea: z.string().min(3).max(5000),
    network: z.enum(['x', 'linkedin', 'threads']),
    format: z.enum(['single', 'thread']).optional(),
    linkedinPageId: z
      .string()
      .regex(/^\d{1,20}$/u)
      .optional(),
    imageUrl: z.string().url().startsWith('https://').max(2048).optional(),
  })
  .strict()
export const editArgs = base.extend({ postId, instruction: z.string().min(2).max(2000) }).strict()
export const draftsArgs = base
  .extend({ limit: z.number().int().min(1).max(50).optional() })
  .strict()
export const postArgs = base.extend({ postId }).strict()
export const suggestArgs = base
  .extend({
    network: z.enum(['x', 'linkedin', 'threads']).optional(),
    count: z.number().int().min(1).max(10).optional(),
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/u)
      .optional(),
    preferredLocalTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/u)
      .optional(),
  })
  .strict()
export const radarArgs = base
  .extend({
    query: z.string().min(1).max(200).optional(),
    period: z.enum(['7d', '30d', '90d', '365d']).optional(),
    sort: z.enum(['engagement', 'impressions', 'recent']).optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict()
/** What the person approves on the card: the whole post, where it goes, and when. */
const proposal = {
  postId,
  account: z.string().min(1).max(64),
  network: z.enum(['x', 'linkedin', 'threads']),
  items: z.array(z.string().min(1).max(40000)).min(1).max(30),
  linkedinPage: z.string().max(64).nullable().optional(),
  images: z.number().int().min(0).max(30).optional(),
}

export const publishArgs = base.extend(proposal).strict()
export const scheduleArgs = base.extend({ ...proposal, at: z.string().min(10).max(40) }).strict()
export const unscheduleArgs = base.extend({ postIds: z.array(postId).min(1).max(20) }).strict()
