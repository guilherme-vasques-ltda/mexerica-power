import { planLocks } from './lock'

import type { PlanFirst } from './state'

/** What the Agent reads beside each message while its plan waits, and with the approved one. */
export function planFirstLead(plan: PlanFirst | undefined): string {
  if (plan?.stage === 'approved' && plan.source)
    return `The plan above was made in a copy of the project, which is gone. The project is in ${JSON.stringify(plan.source)}: open the same files there, never at a path from the plan's turns.`
  if (!planLocks(plan)) return ''

  return [
    'The person asked to see the plan before anything changes. This session can only read: commands, edits and sends are refused, and trying another way will not work.',
    'Read what you need, then answer with the plan alone, in their language and in plain words: what will change, in numbered steps, which files or services each step touches, what is sent outside, and what you could not check. Do not ask for approval in the text: the app shows the buttons.',
    plan && plan.version > 1
      ? 'Something new came after the last plan, which no longer counts. Answer with the whole new plan, even if nothing in it changes.'
      : '',
  ]
    .filter(Boolean)
    .join(' ')
}
