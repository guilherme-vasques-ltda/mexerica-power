// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A plan the connection's owner lets go without the card (MEP-1421). The Bot still only drafts;
// the server confirms it here, by the owner's rule, or leaves the card with the reason.
import { heldByVoice } from '@/mexerica/voice/relay/origin'

import { decide, ruleFits, spendUnit, spendUnitsOf } from './auto-policy'
import { autoStore } from './auto-store'
import { invalid, missing, permit } from './contract'
import { allowed, propose } from './service'
import { turnOnlyReads } from './turn-guard'
import { onlyPlanTools, turnRecords } from './turn-record'

import type { AutoDecision, AutoTarget } from './auto-policy'
import type {
  Audience,
  Connection,
  Operation,
  RecordPlan,
  Scope,
  Snapshot,
  StepInput,
} from './contract'
import type { Services } from './service'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type TurnFacts = Partial<PreviewToolContext>
type Checks = {
  held?: (sessionId: string) => Promise<boolean>
  store?: typeof autoStore
  onlyReads?: typeof turnOnlyReads
  records?: ReturnType<typeof turnRecords>
}

/** Devin holds its own ACU limit; any other service must let the worker read and stop it. */
const canStop = (deps: Services, c: Connection) => {
  const adapter = deps.adapters[c.target.provider]

  return (
    spendUnit(c.target.provider) === 'acu' ||
    (typeof adapter.stop === 'function' && typeof adapter.spend === 'function')
  )
}
/** External steps per connection: each one is a send the day counts. */
const sends = (plan: RecordPlan) => {
  const count = new Map<string, number>()

  for (const s of plan.steps)
    if (s.destination !== 'local') count.set(s.destination, (count.get(s.destination) ?? 0) + 1)

  return [...count]
}

/**
 * The server says it can send by rule, and for which services; an older app ignores both. Only
 * while some runtime keeps a full record of its turns, so the app never offers what cannot happen.
 */
export const announced = (view: Snapshot, eligible: readonly string[] = []): Snapshot => ({
  ...view,
  ...(eligible.length ? { autoDispatchBots: eligible } : {}),
  features: [...(view.features ?? []), ...(eligible.length ? ['autoDispatch' as const] : [])],
  spendUnits: spendUnitsOf(view.services ?? view.providers),
})

/** Only the connection's owner reaches this: connections are kept per person. */
export async function setAutoRule(
  deps: Services,
  scope: Scope,
  op: Extract<Operation, { kind: 'autoDispatch' }>,
  store = autoStore,
) {
  const c = (await allowed(deps, scope)).find((item) => item.id === op.id)

  if (!c) throw missing()
  if (op.rule && (!ruleFits(c.target, c.grants[op.botId], op.rule) || !canStop(deps, c)))
    throw invalid()
  await store.setRule(scope, op.id, op.botId, op.rule)
}

/** The key was refused on a step drafted under the connection's current version. */
function refusedKey(c: Connection, recent: RecordPlan[]) {
  return recent.some((plan) =>
    plan.steps.some(
      (s, i) =>
        s.destination === c.id &&
        s.errorCode === 'reauthorization_required' &&
        plan.versions[i] === permit(c, plan.botId),
    ),
  )
}

export async function sendByRule(
  deps: Services,
  who: Audience,
  plan: RecordPlan,
  facts: TurnFacts,
  {
    held = heldByVoice,
    store = autoStore,
    onlyReads = turnOnlyReads,
    records = turnRecords((scope, id) => deps.store.find(scope, id)),
  }: Checks = {},
): Promise<AutoDecision> {
  const connections = await allowed(deps, who, who.botId)
  const ruled = connections.filter((c) => c.auto?.[who.botId])

  if (!plan.steps.some((s) => ruled.some((c) => c.id === s.destination)))
    return { auto: false, reason: 'no_rule' }
  const recent = await deps.store.plans(who)
  const targets: AutoTarget[] = await Promise.all(
    connections.map(async (c) => ({
      id: c.id,
      target: c.target,
      grant: c.grants[who.botId],
      rule: c.auto?.[who.botId],
      refused: refusedKey(c, recent) || (await store.refused(who, c.id).catch(() => true)),
      canStop: canStop(deps, c),
    })),
  )
  const counts = await Promise.all(
    ruled.map(async (c) => [c.id, await store.sentSince(who, who.botId, c.id)] as const),
  )
  const turnKey = facts.turnKey ?? plan.turnKey
  const untrusted = async () =>
    (await onlyReads({
      ...facts,
      sessionId: facts.sessionId ?? who.sessionId,
      userId: facts.userId ?? who.userId,
      teamId: facts.teamId ?? who.teamId,
      turnKey,
    }).catch(() => true)) ||
    (turnKey ? await store.untrustedInTurn(who, turnKey).catch(() => true) : false)
  let decision = decide({
    turn: {
      person: (facts.callerTurnOrigin ?? facts.turnOrigin) === 'user' && facts.turnHuman === true,
      wake: Boolean(who.wake),
      voice: await held(who.sessionId).catch(() => true),
      external: Boolean(facts.slackThread),
      audience: await deps.audience(who, who.botId).catch(() => 'people' as const),
      readOverview: Boolean(plan.readOverview),
      untrustedRead: await untrusted(),
      onlyPlanTools: onlyPlanTools(
        await records
          .read({
            userId: who.userId,
            teamId: who.teamId,
            botId: who.botId,
            sessionId: facts.sessionId ?? who.sessionId,
            chatId: who.sessionId,
            planId: plan.id,
            turnKey,
            ...(plan.nativeTurn ? { proposalId: plan.nativeTurn.proposalId } : {}),
          })
          .catch(() => undefined),
        records.runtimes,
      ),
    },
    action: plan.action,
    steps: plan.steps,
    targets,
    sentToday: Object.fromEntries(counts),
  })
  const now = Date.now()
  const taken: [string, number][] = []
  const giveBack = () =>
    Promise.all(taken.map(([id, n]) => store.release(who, who.botId, id, n, now)))

  if (decision.auto)
    for (const [id, n] of sends(plan)) {
      const max = ruled.find((c) => c.id === id)?.auto?.[who.botId]?.maxPerDay ?? 0

      if (!(await store.reserve(who, who.botId, id, n, max, now))) {
        decision = { auto: false, reason: 'daily' }
        await giveBack()
        break
      }
      taken.push([id, n])
    }
  await deps.store
    .save(
      who,
      decision.auto
        ? {
            ...plan,
            approvedAt: now,
            state: 'active',
            sentByRule: true,
            caps: decision.caps,
            steps: plan.steps.map((s) => ({ ...s, status: 'queued' })),
          }
        : { ...plan, heldBy: decision.reason },
      decision.auto ? now : undefined,
    )
    .catch(async (error: unknown) => {
      if (decision.auto) await giveBack()
      throw error
    })

  return decision
}

/** `plugin_propose`: the draft, then the rule; any doubt leaves the card. */
export async function proposeInTurn(
  deps: Services,
  who: Audience,
  input: { project: string; steps: StepInput[] },
  turnKey: string | undefined,
  facts: TurnFacts,
  checks?: Checks,
  nativeTurn?: RecordPlan['nativeTurn'],
) {
  const read = turnKey ? await deps.store.readInTurn(who, turnKey) : false
  const planId = await propose(deps, who, input.project, input.steps, {
    turnKey,
    ...(read ? { readOverview: true as const } : {}),
    ...(nativeTurn ? { nativeTurn } : {}),
  })
  const plan = await deps.store.find(who, planId)
  const decision = await sendByRule(deps, who, plan, facts, checks).catch((): AutoDecision => ({
    auto: false,
    reason: 'no_rule',
  }))

  return decision.auto
    ? {
        planId,
        approval: 'sent_by_rule',
        note: 'Sent by the connection owner’s rule, within its limits. Check plugin_status for progress.',
      }
    : {
        planId,
        approval: 'pending',
        note: 'Card prepared. Wait for the person. No task has been sent.',
      }
}
