// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

const text = (max: number) => z.string().trim().min(1).max(max)
const output = z
  .object({
    name: text(100),
    instructions: text(4000),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  })
  .partial()
  .strict()

export function automationDraftFromAnswer(answer: string) {
  try {
    const result = output.safeParse(JSON.parse(answer))

    if (
      result.success &&
      Object.keys(result.data).length &&
      (result.data.hour === undefined) === (result.data.minute === undefined)
    )
      return result.data
  } catch {
    // An answer that cannot fill the form leaves the person's draft alone.
  }

  return null
}
