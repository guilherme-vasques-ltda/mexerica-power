// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import { isCredentialRejected, isInsufficientScope, Rejected } from './adapter'
import { autoStore } from './auto-store'
import { watched, watchSpend } from './auto-watch'
import { permit, conflict, day, missing } from './contract'
import {
  blocked,
  captured,
  doubt,
  followed,
  pending,
  reserve,
  sendKey,
  settled,
  stale,
  uncertain,
} from './dispatch-queue'
import { planSuspended, suspended } from './platform/delegation-overlay'
import { resolveOwner } from './service'

import type { Audience, RecordPlan, Scope, Step } from './contract'
import type { Services } from './service'

const reauthorizationError =
  'Credencial recusada ou revogada. Reautorize a conexão nas configurações de Plugins.'
const insufficientScopeError = 'Permissão ou escopo insuficiente no serviço para esta operação.'
const interval = 30_000
/** A task the rule sent with a spending cap is read as often as the worker runs. */
const watching = 5_000
/** Only uncertain work is left: it is still read, less often. */
const doubting = 120_000

const daily = 'O limite de envios do dia foi atingido. Crie outro pedido depois.'

/** A refused key, kept on the connection until it is replaced, or a missing permission. */
async function refusal(who: Scope, connectionId: string, error: unknown) {
  if (isCredentialRejected(error)) {
    await autoStore.markRefused(who, connectionId).catch(() => {})

    return { error: reauthorizationError, errorCode: 'reauthorization_required' as const }
  }
  if (isInsufficientScope(error))
    return { error: insufficientScopeError, errorCode: 'insufficient_scope' as const }
}

async function request(
  deps: Services,
  who: Audience,
  plan: RecordPlan,
  index: number,
  step: Step,
): Promise<Step> {
  const { connection: c, token } = await deps.store.credentials(who, step.destination)
  const { target } = c
  const grant = c.grants[who.botId]
  const off = (await suspended(deps, who, [target.provider])).size > 0

  // Taking the Bot's access away stops new sends, never the spending watch over one already out.
  if (
    ((!grant || off) && !watched(plan, index, step)) ||
    !deps.available(who).includes(target.provider)
  )
    return blocked(step)
  const adapter = deps.adapters[target.provider]

  if (step.status !== 'sending') {
    if (!step.remote?.id) return { ...step, status: 'unknown', error: uncertain }
    let read: Step

    try {
      const share =
        !off && grant === 'approve' && step.result && permit(c, who.botId) === plan.versions[index]
      const remote = await adapter.status(target, token, step.remote, share)

      read = captured({ ...step, result: share }, remote)
    } catch (error) {
      // A refused status or summary never skips the spending watch below.
      read = {
        ...step,
        ...((await refusal(who, c.id, error)) ?? {
          error: 'Não foi possível atualizar. O envio não será repetido.',
        }),
      }
    }

    return watchSpend(adapter, target, token, plan, index, step, read)
  }

  if (off || grant !== 'approve' || permit(c, who.botId) !== plan.versions[index])
    return blocked(step)
  const max = c.auto?.[who.botId]?.maxPerDay ?? 0

  if (plan.sentByRule && !(await autoStore.stamp(who, who.botId, c.id, plan.approvedAt!, max)))
    return blocked(step, daily)
  const key = sendKey(plan, index)

  try {
    if (!plan.action) {
      const started = captured(step, await adapter.launch(target, token, step.prompt, key))

      return started.status === 'completed'
        ? await watchSpend(adapter, target, token, plan, index, step, started)
        : started
    }
    const receipt = plan.source?.remote

    if (receipt && plan.action === 'followUp' && adapter.followUp) {
      const sent = await adapter.followUp(target, token, receipt, step.prompt, key)
      const next = captured(step, sent)

      // A run number of its own can be read; the earlier task's cannot tell if this arrived.
      return sent.status === 'unknown' && (!sent.runId || sent.runId === receipt.runId)
        ? doubt(plan, next)
        : next
    }
    if (receipt && plan.action === 'stop' && adapter.stop) {
      const stopped = await adapter.stop(target, token, receipt)

      // Only a read may follow an ambiguous interruption. Never repeat the original mutation.
      if (stopped.id && stopped.status === 'unknown') {
        return {
          ...captured(step, stopped),
          status: 'waiting',
          error: 'Confira a interrupção no serviço.',
        }
      }

      return captured(step, stopped)
    }

    return blocked(step)
  } catch (error) {
    const refused = await refusal(who, c.id, error)

    if (refused) return { ...step, status: 'failed', ...refused }

    return error instanceof Rejected
      ? { ...step, status: 'failed', error: 'O serviço recusou o pedido.' }
      : doubt(plan, step)
  }
}

async function execute(
  deps: Services,
  scope: Scope,
  plan: RecordPlan,
  index: number,
  step: Step,
): Promise<Step> {
  if (!['sending', 'running', 'waiting'].includes(step.status) && !followed(plan, index, step))
    return step
  if (!plan.approvedAt || (Date.now() - plan.approvedAt >= day && step.status === 'sending'))
    return blocked(step, stale)
  try {
    const who = await resolveOwner(deps, scope, plan)

    if (step.destination !== 'local') return await request(deps, who, plan, index, step)

    return step.status === 'sending'
      ? { ...step, localStartedAt: Date.now(), status: 'running' }
      : step
  } catch (error) {
    if (step.status !== 'sending' && !(error instanceof AppError))
      return { ...step, error: 'Falha temporária ao atualizar o andamento.' }

    return blocked(step)
  }
}

async function conclude(deps: Services, scope: Scope, plan: RecordPlan) {
  if (plan.notified || (await planSuspended(deps, scope, plan))) return
  const claimed = await deps.store.save(scope, { ...plan, notified: true })
  const who = await resolveOwner(deps, scope, claimed)
  const states = claimed.steps.map((step, i) => `${String(i + 1)} ${step.status}`).join(', ')

  // Never inject third-party output into a wake-up. A result is read separately, with current grants.
  await deps.notify(
    who,
    `${plan.id}-done`,
    `Plano ${plan.id} encerrado. Etapas: ${
      states
    }. Consulte plugin_status e plugin_result se autorizados. Resuma para o dono, sem executar outras ações.${
      claimed.steps.some((step) => step.status === 'unknown')
        ? ' Em etapa unknown, pergunte ao dono se o trabalho começou no serviço. Não proponha enviar de novo antes da resposta.'
        : ''
    }`,
  )
}

// Persist running + release the claim before waking the bot, even for an instant reply.
async function wakeLocal(deps: Services, scope: Scope, plan: RecordPlan, indices: number[]) {
  const who = await resolveOwner(deps, scope, plan)
  const prompt = [
    'Execute no Mexerica somente as etapas locais confirmadas pelo dono. Não envie a outro serviço.',
    ...indices.map((index) =>
      JSON.stringify({ planId: plan.id, index, prompt: plan.steps[index]!.prompt }),
    ),
    'Para cada etapa, chame plugin_local_finish com planId, index e success. Só marque sucesso após verificar. Se não puder executar, registre falha.',
  ].join('\n')

  try {
    await deps.notify(who, `${plan.id}-local-${indices.join('-')}`, prompt)
  } catch {
    for (const index of indices) await finishLocal(deps, who, plan.id, index, false)
  }
}

// Each replica uses the same durable claim. Even two simultaneous refreshes cannot repeat a launch.
export async function advance(deps: Services, scope: Scope, id: string) {
  const current = await deps.store.find(scope, id)
  const now = Date.now()

  if (current.state !== 'active' || (current.busyUntil ?? 0) > now) return
  const reserved = reserve(current, now)
  const plan = await deps.store.save(scope, reserved, reserved.busyUntil)
  const steps = await Promise.all(plan.steps.map((step, i) => execute(deps, scope, plan, i, step)))
  const waiting = steps.some(pending)
  const active = waiting || steps.some((step, i) => followed(plan, i, step))
  const immediate = steps.some(
    (s) =>
      s.status === 'queued' && s.after !== undefined && settled(plan, s.after, steps[s.after]!),
  )
  const fast = steps.some((s, i) => (pending(s) || followed(plan, i, s)) && watched(plan, i, s))
  const pause = fast ? watching : waiting ? interval : doubting
  const next = active ? Date.now() + (immediate ? 0 : pause) : undefined
  const saved = await deps.store.save(
    scope,
    { ...plan, steps, busyUntil: undefined, state: active ? 'active' : 'closed' },
    next,
  )

  const local = plan.steps.flatMap((step, i) =>
    step.destination === 'local' &&
    step.status === 'sending' &&
    saved.steps[i]?.status === 'running'
      ? [i]
      : [],
  )

  if (local.length) await wakeLocal(deps, scope, saved, local)
  if (!active) await conclude(deps, scope, saved)
}

export async function finishLocal(
  deps: Services,
  who: Audience,
  id: string,
  index: number,
  success: boolean,
) {
  const plan = await deps.store.find(who, id)
  const step = plan.steps[index]

  if (who.botId !== plan.botId || who.sessionId !== plan.sessionId || step?.destination !== 'local')
    throw missing()
  if (plan.state !== 'active' || plan.busyUntil || step.status !== 'running') throw conflict()
  step.status = success ? 'completed' : 'failed'
  await deps.store.save(who, plan, Date.now())
}

export async function tick(deps: Services) {
  const jobs = await deps.store.due(Date.now())

  for (let i = 0; i < jobs.length; i += 3) {
    await Promise.allSettled(jobs.slice(i, i + 3).map((job) => advance(deps, job, job.id)))
  }
}

export function startWorker(deps: Services) {
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void tick(deps)
      .catch(() => {
        console.warn('[plugins] check unavailable')
      })
      .finally(() => {
        running = false
      })
  }, 5_000)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}
