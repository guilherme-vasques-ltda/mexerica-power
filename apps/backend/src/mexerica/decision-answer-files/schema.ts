// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

const choices = z.array(z.string().trim().min(1).max(300)).max(10)
const text = z.string().trim().min(1).max(8_000)
const attachments = z
  .array(z.string().regex(/^[0-9a-f]{24}$/u))
  .min(1)
  .max(20)
const oneAnswer = z.object({
  choices: choices.optional(),
  text: text.optional(),
  attachments: attachments.optional(),
})

export const answerBody = oneAnswer
  .extend({
    questions: z.array(oneAnswer.strict()).max(4).optional(),
    answeredIn: z.literal('inbox').optional(),
    suggestedFrom: z.string().min(1).max(200).optional(),
    editedSuggestion: z.literal(true).optional(),
    revision: z.number().int().nonnegative().optional(),
  })
  .strict()
  .refine(
    (answer) =>
      answer.choices?.length ||
      answer.text ||
      answer.questions?.length ||
      answer.attachments?.length,
  )
