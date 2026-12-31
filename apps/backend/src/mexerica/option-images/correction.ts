// update_user_decision: new details are authorized again, and those kept stay only while their
// option is still offered as a single choice.
import { keptOptionDetails } from './resolve'

import type { AskedCard } from './resolve'
import type { OptionDetail } from './types'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionQuestion } from '@/lib/agent/tools-skilled/types'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Patch = {
  options?: string[]
  multiSelect?: boolean
  questions?: DecisionQuestion[]
  optionDetails?: unknown
}

function stillMatching(details: DecisionQuestion['optionDetails'], choice: Patch) {
  const kept = choice.multiSelect
    ? []
    : (details ?? []).filter(({ option }) => choice.options?.includes(option))

  return kept.length ? kept : undefined
}

function carried(question: DecisionQuestion, stored: InputRequest): DecisionQuestion {
  if (question.optionDetails) return question
  const before = stored.questions?.find((entry) => entry.question === question.question)
  const optionDetails = stillMatching(before?.optionDetails, question)

  return optionDetails ? { ...question, optionDetails } : question
}

/** The patch as it is to be stored, `optionDetails: null` removing them; or why it is refused. */
export async function correctedOptionDetails<T extends Patch>(
  ctx: PreviewToolContext,
  ownerUserId: string,
  stored: InputRequest,
  patch: T,
): Promise<(Omit<T, 'optionDetails'> & { optionDetails?: OptionDetail[] | null }) | string> {
  const { optionDetails: asked, ...rest } = patch
  const choice = {
    options: patch.options ?? stored.options,
    multiSelect: patch.multiSelect ?? stored.multiSelect,
  }
  const kept = await keptOptionDetails(ctx, ownerUserId, {
    ...choice,
    category: stored.category,
    ...(asked ? { optionDetails: asked } : {}),
    ...(patch.questions ? { questions: patch.questions } : {}),
  } as AskedCard)

  if (typeof kept === 'string') return kept
  const questions = kept.questions?.map((question) => carried(question, stored))
  let optionDetails: OptionDetail[] | null | undefined = kept.optionDetails

  if (!optionDetails && stored.optionDetails) {
    const matching = stillMatching(stored.optionDetails, choice) as OptionDetail[] | undefined

    if (matching?.length !== stored.optionDetails.length) optionDetails = matching ?? null
  }

  return {
    ...rest,
    ...(questions ? { questions } : {}),
    ...(optionDetails === undefined ? {} : { optionDetails }),
  }
}
