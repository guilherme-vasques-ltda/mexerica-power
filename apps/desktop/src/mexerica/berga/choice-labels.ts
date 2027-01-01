// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { BergaAi, BergaCeiling, BergaChoice } from './step-types.ts'

/** From here on the plan is near its end, so who shares it matters in the line itself. */
const NEAR_END = 80
const CLAUDE = /^(?:claude-)?(opus|sonnet|haiku|fable)(?:-(\d+)(?:-(\d{1,2}))?)?(?:-\d{8})?$/iu

/** The model as people say it: "Claude Sonnet 5.6", or the agent and the model's own id. */
function modelName(agent: string, model: string | undefined) {
  const short = agent === 'Claude Code' ? 'Claude' : agent

  if (!model || model === 'default') return short
  const [, family, major, minor] = CLAUDE.exec(model) ?? []

  if (!family) return `${short} ${model}`
  const version = [major, minor].filter(Boolean).join('.')

  return ['Claude', family.charAt(0).toUpperCase() + family.slice(1).toLowerCase(), version]
    .filter(Boolean)
    .join(' ')
}

function aiName({ agent, account, computer }: BergaAi, model?: string) {
  const ai = account ? `${modelName(agent, model)} (${account})` : modelName(agent, model)

  return computer ? t('{ai} on {computer}', { ai, computer }) : ai
}

const names = (list: BergaAi[]) => list.map((ai) => aiName(ai)).join(', ')

function why({ ai, why: reason, insteadOf, spentTogether }: BergaChoice) {
  if (reason === 'step') return t('chosen in this request')
  if (reason === 'rule') return t('by this Agent’s rule')
  if (reason === 'own') return t('this Agent’s usual AI')
  if (spentTogether.length)
    return t('{names} share a plan that ran out', { names: names(spentTogether) })
  if (!insteadOf) return t('the first choice was not available')

  return insteadOf.computer && insteadOf.computer !== ai.computer
    ? t('the one on {computer} was not available', { computer: insteadOf.computer })
    : t('{name} was not available', { name: insteadOf.account ?? insteadOf.agent })
}

/** The line under a step: which AI, why, and how much of its plan was used. */
export function choiceLine(choice: BergaChoice): string {
  const { ai, model, usedPercent, sharedWith } = choice

  return [
    aiName(ai, model),
    why(choice),
    ...(usedPercent === undefined
      ? []
      : [t('{percent}% of the plan used', { percent: usedPercent })]),
    ...(usedPercent !== undefined && usedPercent >= NEAR_END && sharedWith.length
      ? [t('shared with {names}', { names: names(sharedWith) })]
      : []),
  ].join(' · ')
}

/** What the line leaves out, one sentence each. */
export function choiceDetails({ usedPercent, sharedWith }: BergaChoice): string[] {
  return [
    usedPercent === undefined
      ? t('Plan usage was not reported when this step started.')
      : t('{percent}% of the plan was already used when this step started.', {
          percent: usedPercent,
        }),
    ...(sharedWith.length
      ? [t('The same plan is used by: {names}.', { names: names(sharedWith) })]
      : []),
  ]
}

/** Why a ceiling keeps the step from running; `name` is the Agent's. */
export function ceilingReason(kind: BergaCeiling['kind'], name: string): string {
  switch (kind) {
    case 'unmeasured':
      return t(
        'Agent {name} has a spend limit, and some work this month did not report its cost.',
        {
          name,
        },
      )
    case 'unread':
      return t('Agent {name} has a spend limit, and the spend could not be checked now.', { name })
    case 'spent':
      return t('Agent {name} reached its spend limit for this month.', { name })
    case 'runs':
      return t('Agent {name} reached its run limit for this month.', { name })
  }
}
