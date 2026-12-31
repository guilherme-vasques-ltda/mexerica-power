import { t } from '../../i18n/index.ts'

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Destination, Plan, Snapshot, Step, StepInput } from './contract.ts'

export const providerNames = {
  capy: 'Capy',
  devin: 'Devin',
  cursor: 'Cursor',
  paradev: 'Paradev',
  t3: 'T3 Code',
  cloudroom: 'Cloudroom',
} as const

/** The services this server accepts and this app knows; an older server only sends `providers`. */
export const offeredServices = (snapshot: Pick<Snapshot, 'providers' | 'services'>) =>
  (snapshot.services ?? snapshot.providers).filter((provider) =>
    Object.hasOwn(providerNames, provider),
  )

/** Cloudroom's note on a new connection is fixed, so it is shown in the app's language. */
export const detailText = (destination: Pick<Destination, 'detail' | 'target'>) =>
  destination.target.provider === 'cloudroom'
    ? t(
        'Cloudroom: the key works. The workspace and the execution provider are checked when work is sent.',
      )
    : destination.detail

/** A Devin session ends for good when stopped, unless the server announces it only archives it. */
export const stopsForGood = (destination: Destination | undefined) =>
  destination?.target.provider === 'devin' && !destination.actions.includes('resume')

/** A service's own id (like project_01…) means nothing to a person, so it is never shown. */
export const isRawId = (value: string) => /^[a-z]+_[0-9a-z]{16,}$/iu.test(value.trim())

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
    .filter((part): part is string => Boolean(part) && !isRawId(String(part)))
    .join(' · ')

/** A step's label with the service's name in place of its code and without raw ids. */
export function stepLabel(label: string): string {
  const [first = '', ...rest] = label.split(' · ')
  const name = Object.hasOwn(providerNames, first)
    ? providerNames[first as keyof typeof providerNames]
    : first

  return [name, ...rest.filter((part) => !isRawId(part))].filter(Boolean).join(' · ')
}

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

/** A step nobody can tell started waits for the person to look in the service. */
export const asksPerson = (plan: Plan) => plan.steps.some((step) => step.ask)

export function visiblePlans(plans: Plan[], history: boolean) {
  const recent = [...plans].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  if (history) return recent
  let closed = false

  return recent.filter((plan) => {
    if (plan.state === 'draft' || plan.state === 'active' || asksPerson(plan)) return true
    if (closed) return false
    closed = true

    return true
  })
}

const stepViewStatus = (step: Step) =>
  step.status === 'running' && step.remote?.remoteQueued ? 'queued' : step.status

export const stepStatusText = (step: Step) => statusText[stepViewStatus(step)]

/** Only a plan waiting for the person stays above the composer; the rest belong to the chat. */
export const pinnedPlan = (plan: Plan) => plan.state === 'draft' || asksPerson(plan)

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

  return plan.steps.reduce<Plan['steps'][number]['status']>((worst, step) => {
    const status = stepViewStatus(step)

    return statusOrder.indexOf(status) < statusOrder.indexOf(worst) ? status : worst
  }, 'cancelled')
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

const SCHEME = /^https?:\/\//iu
const ADDRESS = /^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?:\/|$)/u
const HOST_PATH = /^[a-z\d-]{1,63}(?:\.[a-z\d-]{1,63}){1,5}\//iu
const EDGE = `()<>"'.,;:!?]`
const trimEdges = (word: string) => {
  let start = 0
  let end = word.length

  while (start < end && EDGE.includes(word.charAt(start))) start++
  while (end > start && EDGE.includes(word.charAt(end - 1))) end--

  return word.slice(start, end)
}

/** Links in a card's text that do not point at GitHub, with or without a scheme. */
export function foreignLinks(text: string) {
  const words = text
    .split(/\s+/u)
    .map(trimEdges)
    .filter((word) => SCHEME.test(word) || ADDRESS.test(word) || HOST_PATH.test(word))

  return [...new Set(words)].filter((value) => {
    try {
      const url = new URL(SCHEME.test(value) ? value : `https://${value}`)

      return url.hostname !== 'github.com' || !/^https:/iu.test(value) || Boolean(url.username)
    } catch {
      return true
    }
  })
}

/** The same Bots, in any order. */
export const sameBots = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id))
