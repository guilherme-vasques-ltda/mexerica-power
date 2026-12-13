import { t } from '../../i18n/index.ts'

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Destination, Plan, Snapshot, StepInput } from './contract.ts'

export const providerNames = {
  capy: 'Capy',
  devin: 'Devin',
  cursor: 'Cursor',
  paradev: 'Paradev',
  t3: 'T3 Code',
} as const

export const targetText = (target: Destination['target']) =>
  [
    target.project,
    target.organization,
    target.captain,
    target.host,
    target.endpoint,
    target.agent,
    target.branch,
  ]
    .filter(Boolean)
    .join(' · ')

export function eligibleDestinations(
  destinations: Destination[],
  plan: Pick<Plan, 'botId' | 'project'>,
) {
  return destinations.filter(
    (destination) =>
      destination.name.normalize().toLowerCase() === plan.project.normalize().toLowerCase() &&
      destination.grants[plan.botId] === 'approve',
  )
}

export function editableSteps(plan: Plan): StepInput[] {
  return plan.steps.map(({ destination, prompt, result, after }) => ({
    destination,
    prompt,
    result,
    ...(after === undefined ? {} : { after }),
  }))
}

export function validSteps(steps: StepInput[], destinations: Destination[], plan: Plan) {
  const allowed = new Set([
    'local',
    ...eligibleDestinations(destinations, plan).map((destination) => destination.id),
  ])

  return (
    steps.length > 0 &&
    steps.length <= 6 &&
    steps.every(
      (step, index) =>
        allowed.has(step.destination) &&
        Boolean(step.prompt.trim()) &&
        step.prompt.length <= 8000 &&
        (step.after === undefined ||
          (Number.isInteger(step.after) && step.after >= 0 && step.after < index)),
    )
  )
}

export function safePluginLink(value: string | undefined) {
  if (!value) return
  try {
    const url = new URL(value)

    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
  } catch {
    return
  }
}

export const statusText = {
  draft: t('Draft'),
  queued: t('Queued'),
  sending: t('Sending'),
  running: t('Running'),
  waiting: t('Waiting for a response'),
  completed: t('Completed'),
  failed: t('Failed'),
  stopped: t('Stopped'),
  unknown: t('Status unknown'),
  cancelled: t('Cancelled'),
} as const

/** Provider refreshes revise receipts, but must not discard an unsent follow-up. */
export const planCardKey = (plan: Plan) =>
  plan.state === 'draft' ? `${plan.id}:${plan.revision}` : plan.id

export function visiblePlans(plans: Plan[], history: boolean) {
  const recent = [...plans].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  if (history) return recent
  let closed = false

  return recent.filter((plan) => {
    if (plan.state === 'draft' || plan.state === 'active') return true
    if (closed) return false
    closed = true

    return true
  })
}

/** Only a plan waiting for the person stays above the composer; the rest belong to the chat. */
export const pinnedPlan = (plan: Plan) => plan.state === 'draft'

const statusOrder: Plan['steps'][number]['status'][] = [
  'failed',
  'unknown',
  'waiting',
  'running',
  'sending',
  'queued',
  'draft',
  'stopped',
  'completed',
  'cancelled',
]

/** One state for a whole plan: the step that most needs attention. */
export function planStatus(plan: Plan): Plan['steps'][number]['status'] {
  if (plan.state === 'cancelled') return 'cancelled'

  return plan.steps.reduce<Plan['steps'][number]['status']>(
    (worst, step) =>
      statusOrder.indexOf(step.status) < statusOrder.indexOf(worst) ? step.status : worst,
    'cancelled',
  )
}

/** Service names only: a step label carries project and account IDs for the details. */
export function planServices(plan: Plan) {
  const names = plan.steps.map((step) => {
    const provider = step.label.split(' · ')[0] as keyof typeof providerNames

    return step.destination === 'local' || !Object.hasOwn(providerNames, provider)
      ? 'Mexerica'
      : providerNames[provider]
  })

  return [...new Set(names)].join(', ')
}

/** The whole-project view exists only on a server that announces it, for a service that has it. */
export const canViewProject = (
  snapshot: Pick<Snapshot, 'features' | 'overviewProviders'>,
  destination: Destination,
) =>
  Boolean(
    snapshot.features?.includes('overview') &&
    snapshot.overviewProviders?.includes(destination.target.provider),
  )

/** Links in a card's text that do not point at GitHub, which deserve a second look. */
export function foreignLinks(text: string) {
  return [...new Set(text.match(/\bhttps?:\/\/[^\s<>"')\]]+/giu) ?? [])].filter((value) => {
    try {
      const url = new URL(value)

      return url.hostname !== 'github.com' || url.protocol !== 'https:' || Boolean(url.username)
    } catch {
      return true
    }
  })
}

/** The same Bots, in any order. */
export const sameBots = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id))
