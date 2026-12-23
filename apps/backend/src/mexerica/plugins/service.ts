// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the overlay lines added here are the only change to this file's size */
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { isCredentialRejected, isInsufficientScope, viewsProjects } from './adapter'
import { conflict, day, equalProject, invalid, laterProviders, missing } from './contract'
import { draftSteps } from './draft'
import { forgetConnection } from './overview-cursors'
import { suspended } from './platform/delegation-overlay'
import { markBots } from './private-bots'
import { publicDestination, publicPlan, visibleTo } from './public-view'
import { holdStopSource } from './stop-source'
import { connectQuota, tooFast, verificationError } from './verification'

import type { Adapter, Provider } from './adapter'
import type { BotAudience } from './audience'
import type { Overlay } from './platform/delegation-overlay'
import type {
  Audience,
  ChangeOp,
  Connection,
  Operation,
  RecordPlan,
  Scope,
  Snapshot,
  StepInput,
} from './contract'
import type { Store } from './store'

export type Services = {
  store: Store
  adapters: Record<Provider, Adapter>
  available: (scope: Scope) => Provider[]
  identify: (scope: Scope, sessionId: string) => Promise<Audience>
  notify: (audience: Audience, id: string, text: string) => Promise<void>
  /** Who else reads the Bot's chats; results go only to `owner` (see audience.ts). */
  audience: (scope: Scope, botId: string) => Promise<BotAudience>
  /** One connect attempt for this person in this team; 'limited' once over the window. */
  connectQuota?: (scope: Scope) => Promise<'allowed' | 'limited'>
  /** What the plugin platform switched off; it only takes services away. Absent: nothing is. */
  overlay?: Overlay
}

const busy = () => new AppError(409, 'plugin_limit', 'Conclua ou cancele os pedidos anteriores.')

export async function allowed(deps: Services, scope: Scope, botId?: string) {
  const enabled = deps.available(scope)
  const found = (await deps.store.connections(scope)).filter(
    (c) => enabled.includes(c.target.provider) && (!botId || Object.hasOwn(c.grants, botId)),
  )
  const off = await suspended(
    deps,
    { ...scope, botId: botId ?? (scope as Partial<Audience>).botId },
    found.map((c) => c.target.provider),
  )

  return off.size ? found.filter((c) => !off.has(c.target.provider)) : found
}

export async function snapshot(
  deps: Services,
  scope: Scope,
  sessionId?: string,
  known: readonly Provider[] = laterProviders,
): Promise<Snapshot> {
  const audience = sessionId ? await deps.identify(scope, sessionId) : undefined
  const botId = audience?.botId
  const offered = deps.available(scope)
  const off = await suspended(deps, { ...scope, botId }, offered)
  const providers = off.size ? offered.filter((p) => !off.has(p)) : offered
  const connections = await deps.store.connections(scope)
  const destinations = connections
    .filter((c) => visibleTo(c, known, providers, botId))
    .map((c) => ({
      ...publicDestination(c),
      ...(botId ? { grants: { [botId]: c.grants[botId]! } } : {}),
    }))
  const plans = await deps.store.plans(scope, botId)

  return {
    destinations,
    plans: plans.filter((p) => !audience || p.sessionId === audience.sessionId).map(publicPlan),
    providers: botId
      ? [...new Set(destinations.map((d) => d.target.provider))]
      : providers.filter((p) => !laterProviders.includes(p)),
    services: providers,
    features: config.projectsArea ? ['overview', 'projectLink', 'captainChat'] : ['overview'],
    overviewProviders: providers.filter((p) => viewsProjects(deps.adapters[p])),
  }
}

export async function checkGrants(deps: Services, scope: Scope, grants: Connection['grants']) {
  for (const id of Object.keys(grants)) {
    if ((await deps.identify(scope, id)).botId !== id) throw missing()
  }
}

async function connect(deps: Services, scope: Scope, op: Extract<Operation, { kind: 'connect' }>) {
  const { name, target, token, grants } = op

  if (!deps.available(scope).includes(target.provider)) throw missing()
  if ((await suspended(deps, scope, [target.provider])).size) throw missing()
  const adapter = deps.adapters[target.provider]
  const connections = await deps.store.connections(scope)

  if (connections.some((c) => c.target.provider === target.provider && equalProject(c.name, name)))
    throw conflict()
  if (connections.length >= 100) throw busy()
  await checkGrants(deps, scope, grants)
  // Each attempt can call the service up to three times with the person's token.
  if ((await (deps.connectQuota ?? connectQuota)(scope)) === 'limited') throw tooFast()
  let detail: string
  let checked = target

  try {
    adapter.validate(target)
    if (adapter.resolve) checked = await adapter.resolve(target, token)
    detail = await adapter.verify(checked, token)
  } catch (error) {
    throw verificationError(error, scope)
  }
  const actions: Connection['actions'] = []

  if (adapter.followUp) actions.push('followUp')
  if (adapter.stop) actions.push('stop')
  await deps.store.connect(
    scope,
    {
      id: randomUUID(),
      name,
      target: checked,
      grants,
      version: randomUUID(),
      actions,
      detail: detail.split(token).join('•••').slice(0, 512),
    },
    token,
  )
  await markBots(scope, Object.keys(grants))
}

export async function propose(
  deps: Services,
  who: Audience,
  project: string,
  input: StepInput[],
  source?: Pick<RecordPlan, 'source' | 'action' | 'turnKey' | 'readOverview' | 'nativeTurn'>,
) {
  const { sessionId, botId } = who
  const connections = await allowed(deps, who, botId)

  if (!connections.some((c) => equalProject(c.name, project) && c.grants[botId] === 'approve'))
    throw missing()
  const plan: RecordPlan = {
    id: randomUUID(),
    revision: randomUUID(),
    sessionId,
    botId,
    project,
    state: 'draft',
    createdAt: new Date().toISOString(),
    ...draftSteps(connections, botId, project, input),
    ...source,
  }

  if (plan.source) plan.steps[0]!.remote = plan.source.remote
  const recent = await deps.store.plans(who, botId)

  if (recent.filter((p) => p.state === 'draft').length >= 5) throw busy()
  await deps.store.create(who, plan)

  return plan.id
}

export async function resolveOwner(deps: Services, scope: Scope, plan: RecordPlan) {
  const who = await deps.identify(scope, plan.sessionId)

  if (who.botId !== plan.botId || who.sessionId !== plan.sessionId) throw missing()

  return who
}

export async function actionDraft(
  deps: Services,
  who: Audience,
  plan: RecordPlan,
  op: Extract<Operation, { kind: 'stop' | 'followUp' }>,
) {
  const step = plan.steps[op.index]

  if (
    !step?.remote?.id ||
    step.status === 'unknown' ||
    plan.action === 'stop' ||
    step.destination === 'local'
  )
    throw invalid()
  if (op.kind === 'stop' && !['running', 'waiting'].includes(step.status)) throw conflict()
  const connection = (await allowed(deps, who, who.botId)).find((c) => c.id === step.destination)

  if (!connection?.actions.includes(op.kind) || connection.grants[who.botId] !== 'approve')
    throw missing()
  const follow = op.kind === 'followUp'
  const input = {
    destination: step.destination,
    prompt: follow ? op.prompt : 'Interromper execução',
    result: follow && op.result,
  }
  const { id, runId, url, status } = step.remote

  return propose(deps, who, plan.project, [input], {
    action: op.kind,
    source: { planId: plan.id, index: op.index, remote: { id, runId, url, status } },
  })
}

async function updateDraft(
  deps: Services,
  scope: Scope,
  plan: RecordPlan,
  op: Extract<Operation, { kind: 'revise' | 'confirm' | 'cancel' }>,
) {
  if (plan.revision !== op.revision || plan.state !== 'draft') throw conflict()
  if (op.kind === 'cancel') {
    await deps.store.save(scope, {
      ...plan,
      state: 'cancelled',
      steps: plan.steps.map((s) => ({ ...s, status: 'cancelled' })),
    })

    return
  }
  if (Date.now() - Date.parse(plan.createdAt) >= day) throw conflict()
  const who = await resolveOwner(deps, scope, plan)
  const connections = await allowed(deps, scope, who.botId)

  if (op.kind === 'revise') {
    if (
      plan.action &&
      (plan.action === 'stop' ||
        op.steps.length !== 1 ||
        op.steps[0]?.destination !== plan.steps[0]?.destination)
    )
      throw invalid()
    const next = draftSteps(connections, who.botId, plan.project, op.steps)

    if (plan.source) next.steps[0]!.remote = plan.source.remote
    await deps.store.save(scope, { ...plan, ...next })

    return
  }
  const { versions } = draftSteps(connections, who.botId, plan.project, plan.steps)

  const now = Date.now()

  if (versions.some((v, i) => v !== plan.versions[i])) throw conflict()
  if (plan.action === 'stop') await holdStopSource(deps.store, scope, plan, now)
  await deps.store.save(
    scope,
    {
      ...plan,
      approvedAt: now,
      state: 'active',
      steps: plan.steps.map((s) => ({ ...s, status: 'queued' })),
    },
    now,
  )
}

export async function change(deps: Services, scope: Scope, op: ChangeOp) {
  if (op.kind === 'connect') return connect(deps, scope, op)
  if (op.kind === 'reauthorize') {
    const c = (await allowed(deps, scope)).find((item) => item.id === op.id)

    if (!c || c.target.provider !== 't3' || op.endpoint !== c.target.endpoint) throw missing()
    try {
      await deps.adapters.t3.verify(c.target, op.token)
    } catch (error) {
      if (isCredentialRejected(error) || isInsufficientScope(error))
        throw verificationError(error, scope)
      throw invalid()
    }

    return deps.store.reauthorize(scope, c, op.token).then(() => forgetConnection(scope, c.id))
  }
  if (op.kind === 'disconnect')
    return deps.store.disconnect(scope, op.id).then(() => forgetConnection(scope, op.id))
  if (op.kind === 'access') {
    await checkGrants(deps, scope, op.grants)
    await deps.store.access(scope, op.id, op.grants)
    await markBots(scope, Object.keys(op.grants))

    return
  }
  const plan = await deps.store.find(scope, op.id)

  if (op.kind === 'checked') {
    if (plan.state !== 'closed' || plan.steps[op.index]?.status !== 'unknown') throw conflict()
    const steps = plan.steps.map((s, i) => (i === op.index ? { ...s, checked: true as const } : s))

    await deps.store.save(scope, { ...plan, steps })

    return
  }
  if (op.kind === 'followUp' || op.kind === 'stop')
    return actionDraft(deps, await resolveOwner(deps, scope, plan), plan, op)
  await updateDraft(deps, scope, plan, op)
}
