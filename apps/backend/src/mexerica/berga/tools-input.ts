// Input schemas for the Berga leader and specialist tools.
import { z } from 'zod'

export const noEdit = z.object({ label: z.string().max(200).optional() }).strict()
export const text = (max: number) => z.string().trim().min(1).max(max)
const step = z
  .object({
    botId: text(128),
    title: text(120),
    prompt: text(6000).describe('Minimum context required. Do not copy secrets or transcripts.'),
  })
  .strict()
const delegation = step.extend({
  model: text(500).optional(),
  runtimeId: text(256).optional(),
  effort: text(100).optional(),
  dependsOn: z
    .array(z.number().int().min(0).max(4))
    .max(5)
    .optional()
    .describe('Zero-based indices of earlier steps whose result is needed.'),
})

export const request = noEdit.extend({ steps: z.array(delegation).min(1).max(6) })
export const proposedBot = noEdit.extend({
  name: text(80),
  role: text(1500),
  avatar: text(80).optional(),
  summary: text(160).optional(),
})
export const consult = noEdit.extend(step.shape)
export const stop = noEdit.extend({ requestId: text(128) })
