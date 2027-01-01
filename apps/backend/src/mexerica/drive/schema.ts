import { z } from 'zod'

import { captureSchema } from '../wiki-source'
import { sharedFolder } from '../bot-storage/names'

const id = z.string().regex(/^[\w-]{1,128}$/u)
const fields = {
  title: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^\r\n]+$/u),
  folder: z
    .string()
    .max(256)
    .refine((value) => sharedFolder(value) === value),
  template: z.boolean(),
  content: z.string().max(250000),
}

export const createSchema = z
  .object({
    ...fields,
    approvedSource: z
      .object({
        projectId: z.guid(),
        deliverableId: z.guid(),
        revision: z.number().int().positive(),
        receipt: z.guid(),
      })
      .strict()
      .optional(),
    capture: captureSchema.optional(),
    /** Made by the app once per copy, so sending it again never makes a second document. */
    copyKey: z.guid().optional(),
    scope: z.enum(['personal', 'team', 'bot', 'group']),
    ref: id.optional(),
    host: id.optional(),
  })
  .strict()
  .refine(({ approvedSource, capture }) => !(approvedSource && capture))
  .refine(({ copyKey, approvedSource, capture }) => !(copyKey && (approvedSource || capture)))
  .refine(({ scope, ref }) => Boolean(ref) === (scope === 'bot' || scope === 'group'))
  .refine(({ scope, host }) => !host || scope !== 'bot')

const grant = z
  .object({
    kind: z.enum(['user', 'bot']),
    id,
    role: z.enum(['reader', 'editor']),
  })
  .strict()

export const withdrawalSchema = z.object({ withdrawKey: z.guid() }).strict()
const expectedSequence = z.number().int().positive().safe()

export const moveSchema = z.object({ expectedSequence }).strict()

const references = z
  .array(z.object({ id, revision: z.string().regex(/^[0-9a-f]{64}$/u) }).strict())
  .max(24)

export const changeSchema = z
  .object({
    version: z.number().int().positive(),
    change: z.discriminatedUnion('action', [
      z.object({ action: z.literal('review'), expectedSequence, references }).strict(),
      z
        .object({
          action: z.literal('edit'),
          references: references.optional(),
          automatic: z.boolean().optional(),
          ...fields,
        })
        .strict(),
      z
        .object({
          action: z.literal('comment'),
          text: z.string().trim().min(1).max(2000),
          quote: z.string().min(1).max(4000).optional(),
        })
        .strict(),
      z
        .object({ action: z.literal('share'), expectedSequence, grants: z.array(grant).max(50) })
        .strict(),
      z
        .object({
          expectedSequence,
          action: z.enum(['archive', 'restore', 'publish', 'unpublish']),
        })
        .strict(),
    ]),
  })
  .strict()
