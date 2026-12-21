// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { PROJECT_ID } from '../projects/schema'

import { autoRule } from './auto-policy'
import { chatCursor } from './rest-capy-captains'

import type { Remote, Target, Provider } from './adapter'
import type { AutoReason, AutoRule, SpendUnit } from './auto-policy'

export const providers = ['capy', 'devin', 'cursor', 'paradev', 't3', 'cloudroom'] as const
/** Services an app lists only from `services`: an older app reads `providers` and never sees them. */
export const laterProviders: readonly Provider[] = ['cloudroom']
/** The services an app says it can show (`?services=a,b`); an older app names none. */
export const knownServices = (raw: string | undefined): Provider[] =>
  (raw ?? '')
    .slice(0, 200)
    .split(',')
    .filter((name): name is Provider => (providers as readonly string[]).includes(name))
const id = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,128}$/u)
  .refine((k) => !Object.hasOwn(Object.prototype, k))
const uuid = z.string().uuid()

export const threadId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,190}$/u)
const field = z.string().trim().min(1).max(512).regex(/^\S+$/u)

export const projectName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{M}\p{N} ._()/-]+$/u)
const target = z
  .object({
    provider: z.enum(providers),
    project: field,
    organization: field.optional(),
    branch: field.optional(),
    captain: field.optional(),
    acuLimit: z.number().finite().positive().optional(),
    host: field.optional(),
    agent: field.optional(),
    endpoint: field.optional(),
  })
  .strict()
const grants = z
  .record(id, z.enum(['approve', 'status']))
  .refine((v) => Object.keys(v).length <= 100)

export const prompt = z.string().trim().min(1).max(8000)
export const instructions = z
  .array(
    z
      .object({
        destination: z.union([uuid, z.literal('local')]),
        prompt,
        result: z.boolean(),
        after: z.number().int().min(0).max(4).optional(),
      })
      .strict(),
  )
  .min(1)
  .max(6)
const credential = z
  .string()
  .min(1)
  .max(16384)
  .regex(/^[!-~]+$/u)
const version = { id: uuid, revision: uuid }
const receipt = { id: uuid, index: z.number().int().min(0).max(5) }

export const operation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('list'), sessionId: id.optional() }).strict(),
  z
    .object({
      kind: z.literal('connect'),
      name: projectName,
      target,
      token: credential,
      grants,
    })
    .strict(),
  z
    .object({ kind: z.literal('reauthorize'), id: uuid, endpoint: field, token: credential })
    .strict(),
  z.object({ kind: z.literal('access'), id: uuid, grants }).strict(),
  z
    .object({ kind: z.literal('autoDispatch'), id: uuid, botId: id, rule: autoRule.nullable() })
    .strict(),
  z.object({ kind: z.literal('overview'), id: uuid, bots: z.array(id).max(100) }).strict(),
  z.object({ kind: z.literal('projectOverview'), id: uuid }).strict(),
  z.object({ kind: z.literal('projectThread'), id: uuid, thread: threadId }).strict(),
  z.object({ kind: z.literal('disconnect'), id: uuid }).strict(),
  z
    .object({
      kind: z.literal('linkProject'),
      id: uuid,
      projectId: z.string().regex(PROJECT_ID).nullable(),
    })
    .strict(),
  z.object({ kind: z.literal('revise'), ...version, steps: instructions }).strict(),
  z.object({ kind: z.literal('confirm'), ...version }).strict(),
  z.object({ kind: z.literal('cancel'), ...version }).strict(),
  z.object({ kind: z.literal('refresh'), id: uuid }).strict(),
  z.object({ kind: z.literal('followUp'), ...receipt, prompt, result: z.boolean() }).strict(),
  z.object({ kind: z.literal('stop'), ...receipt }).strict(),
  z.object({ kind: z.literal('captains'), id: uuid }).strict(),
  z
    .object({
      kind: z.literal('captainMessages'),
      id: uuid,
      captain: threadId,
      before: chatCursor.optional(),
      after: chatCursor.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('captainSend'),
      id: uuid,
      captain: threadId,
      text: z.string().trim().min(1).max(4000),
      clientKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/u),
    })
    .strict(),
  z.object({ kind: z.literal('captainStop'), id: uuid, captain: threadId }).strict(),
])
export type Operation = z.infer<typeof operation>
/** The side chat with a captain (MEP-625): read and sent only from the person's app session. */
export type ChatOp = Extract<
  Operation,
  { kind: 'captains' | 'captainMessages' | 'captainSend' | 'captainStop' }
>
/** What `change` handles: everything but the reads, the project link and the side chat. */
export type ChangeOp = Exclude<
  Operation,
  | {
      kind:
        | 'list'
        | 'refresh'
        | 'overview'
        | 'projectOverview'
        | 'projectThread'
        | 'linkProject'
        | 'autoDispatch'
    }
  | ChatOp
>
export type StepInput = z.infer<typeof instructions>[number]
export type Scope = { teamId: string; userId: string }
export type Audience = Scope & { botId: string; sessionId: string; wake?: string }
export type Grant = 'status' | 'approve'
export type Destination = {
  id: string
  name: string
  target: Target
  detail: string
  grants: Record<string, Grant>
  /** `steer`: a busy agent can take a new instruction. Older servers never list it. */
  actions: ('followUp' | 'stop' | 'steer')[]
  /** Bots that may read everything running in the project, not only their own tasks. */
  overview?: string[]
  /** The person's Mexerica project this connection's work shows in (MEP-620). */
  mexericaProjectId?: string
  auto?: Record<string, AutoRule> // Bots whose plans go without the card (MEP-1421)
}
export type Connection = Destination & { version: string; permits?: Record<string, string> }
export const permit = (connection: Connection, botId: string) =>
  connection.permits?.[botId] ?? connection.version
export type StepErrorCode =
  'reauthorization_required' | 'insufficient_scope' | 'spend_limit' | 'spend_unread'
export type Step = StepInput & {
  stopRequested?: boolean
  label: string
  status: 'draft' | 'queued' | 'sending' | 'cancelled' | Remote['status']
  localStartedAt?: number
  remote?: Remote
  error?: string
  errorCode?: StepErrorCode
  spend?: number // spent so far, in the service's unit, when the rule sent it
  spendMisses?: number
}
export type Plan = {
  id: string
  revision: string
  sessionId: string
  botId: string
  project: string
  state: 'draft' | 'active' | 'closed' | 'cancelled'
  steps: Step[]
  createdAt: string
  action?: 'followUp' | 'stop'
  /** Proposed in a turn that had read conversations of a project. */
  readOverview?: true
  sentByRule?: true // sent by the connection's rule, without the card
  heldBy?: AutoReason // why a connection with the rule still asked
}
export type Snapshot = {
  destinations: Destination[]
  plans: Plan[]
  providers: Provider[]
  /** Every service this server accepts, `laterProviders` included; absent on an older server. */
  services?: Provider[]
  /** What this server supports beyond the first version; an older app ignores it. */
  features?: ('overview' | 'projectLink' | 'captainChat' | 'autoDispatch')[]
  spendUnits?: Partial<Record<Provider, SpendUnit>>
  autoDispatchBots?: readonly string[]
  /** Providers whose whole project can be read (`overview`). */
  overviewProviders?: Provider[]
}
export type RecordPlan = Plan & {
  nativeTurn?: import('../engine/plan-evidence').PlanEvidence
  turnKey?: string
  versions: string[]
  // A stale worker never reissues an operation that might already have run.
  busyUntil?: number
  notified?: boolean
  approvedAt?: number
  source?: { planId: string; index: number; remote: Remote }
  caps?: (number | null)[] // each step's spend cap when the rule sent it
}
export const missing = () =>
  new AppError(404, 'plugin_not_found', 'Destino ou tarefa indisponível.')
export const conflict = () =>
  new AppError(409, 'plugin_stale', 'A tarefa ou o acesso mudou. Confira a versão atual.')
export const tooMany = () =>
  new AppError(429, 'plugin_rate', 'Limite de consultas. Tente de novo em alguns minutos.')
export const sharedBot = (external: boolean) =>
  external
    ? new AppError(409, 'plugin_external_bot', 'Este Bot está ligado a um canal externo.')
    : new AppError(409, 'plugin_shared_bot', 'Este Bot participa de canais com outras pessoas.')
export const invalid = () =>
  new AppError(400, 'plugin_invalid', 'Confira o projeto, as permissões e as etapas.')
export const publicPlan = ({
  id,
  revision,
  sessionId,
  botId,
  project,
  state,
  steps,
  createdAt,
  action,
  readOverview,
  sentByRule,
  heldBy,
}: RecordPlan): Plan => ({
  id,
  revision,
  sessionId,
  botId,
  project,
  state,
  steps: steps.map(({ stopRequested: _stopRequested, ...step }) => step),
  createdAt,
  ...(action ? { action } : {}),
  ...(readOverview ? { readOverview } : {}),
  ...(sentByRule ? { sentByRule } : {}),
  ...(heldBy ? { heldBy } : {}),
})
/** An app sees a later service's connections only when it named it; a Bot sees only what it was granted. */
export const visibleTo = (
  c: Connection,
  known: readonly Provider[],
  offered: readonly Provider[],
  botId?: string,
) =>
  (!laterProviders.includes(c.target.provider) || known.includes(c.target.provider)) &&
  (!botId || (offered.includes(c.target.provider) && Object.hasOwn(c.grants, botId)))
export const publicDestination = ({
  id,
  name,
  target,
  detail,
  grants,
  actions,
  overview,
  mexericaProjectId,
  auto,
}: Connection): Destination => ({
  id,
  name,
  target,
  detail,
  grants,
  actions:
    target.provider === 'cursor' && actions.includes('followUp') ? [...actions, 'steer'] : actions,
  ...(overview?.length ? { overview } : {}),
  ...(mexericaProjectId ? { mexericaProjectId } : {}),
  ...(auto && Object.keys(auto).length ? { auto } : {}),
})
export const equalProject = (a: string, b: string) =>
  a.normalize().toLowerCase() === b.normalize().toLowerCase()
export const day = 86_400_000
