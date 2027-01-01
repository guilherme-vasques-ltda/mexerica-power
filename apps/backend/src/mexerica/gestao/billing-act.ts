import { billingConfirmationContent } from '../cloud-commerce/billing-action-state'
import {
  billingActionDocumentId,
  startBillingAction,
} from '../cloud-commerce/billing-action-commands'
import { applyResolution } from '../cloud-commerce/billing-resolution'
import { processBillingAction } from '../cloud-commerce/billing-action-processing'
import { cloudBillingActions } from '../cloud-checkout/store'
import { cloudSaleEnabled, cloudSaleRuntime } from '../cloud-sale/runtime'

import { askChange, CONFIRMATION_TTL_MS, takeChange } from './confirmations'
import { billingIntent, parseBillingActionRequest } from './billing-action-input'
import { BILLING_ACTION_TABLE } from './billing-action-table'
import { loadBillingActionContext, makeBillingActionView } from './billing-action-view'
import { failedRefundsKnown, isResolution, makeResolutionView } from './billing-resolve'
import { isRecordId } from './profiles'

import type { Asker } from './confirmations'
import type { BillingActionCommand, CloudBillingAction } from '../cloud-checkout/store'
import type { SalePorts } from '../cloud-checkout/ports'
import type { Operation, OperationResult } from './operations'
import type { BillingActionRequest } from './billing-action-input'
import type { BillingActionView } from './billing-action-view'
import type { askChange as AskChange, takeChange as TakeChange } from './confirmations'

export type BillingActionDeps = {
  enabled?: () => boolean
  ports?: () => SalePorts
  keepMs?: () => number
  ask?: typeof AskChange
  take?: typeof TakeChange
}

const refused = (code: string, status: 400 | 404 | 409 | 503 = 409): OperationResult => ({
  status,
  body: { error: { code } },
})

const enabled = (deps: BillingActionDeps) => deps.enabled?.() ?? cloudSaleEnabled()
const ports = (deps: BillingActionDeps) => deps.ports?.() ?? cloudSaleRuntime().ports
const keepMs = (deps: BillingActionDeps) => deps.keepMs?.() ?? cloudSaleRuntime().keepMs
const targetId = (teamId: string, purchaseId: string) => JSON.stringify([teamId, purchaseId])
const askerOf = (input: Parameters<Operation['run']>[0]): Asker => ({
  userId: input.decision.operator.userId,
  sessionId: input.decision.session.id,
  clientIp: input.clientIp,
})

function requestTarget(body: Record<string, unknown>) {
  return isRecordId(body.teamId) ? { kind: 'team' as const, id: body.teamId } : undefined
}

function asError(error: { status: number; body: unknown }): OperationResult {
  return { status: error.status as 400 | 404 | 409 | 503, body: error.body }
}

function actionCommand(
  request: BillingActionRequest,
  view: BillingActionView,
): BillingActionCommand | null {
  const action = request.action

  if (action === 'change_plan') {
    if (!view.commandPreview) return null

    return {
      action,
      quote: view.commandPreview.quote,
      effectiveAt: view.commandPreview.effectiveAt,
      amountMinor: view.commandPreview.amountMinor,
      direction: view.commandPreview.direction,
    }
  }
  if (action === 'refund')
    return {
      action,
      paymentId: request.values.paymentId as string,
      amountMinor: view.amountMinor,
      currency: view.currency,
      full: view.amountMinor + view.refund!.refundedMinor === view.refund!.paidMinor,
    }
  if (action === 'grant_credits') return { action, credits: request.values.credits as number }
  if (action === 'cancel' && request && request.values.when)
    return { action, when: request.values.when as 'period_end' | 'now' }
  if (action === 'undo_cancel' || action === 'suspend' || action === 'resume') return { action }

  return null
}

function doneBody(action: CloudBillingAction) {
  const result = action.providerResult
  const command = action.command
  const effectiveAt =
    result?.effectiveAt ??
    (command.action === 'change_plan' ? command.effectiveAt : action.completedAt)

  return {
    status: 'done',
    action: command.action,
    ...(effectiveAt ? { effectiveAt: effectiveAt.toISOString() } : {}),
    ...(command.action === 'grant_credits' ? { credits: command.credits } : {}),
    ...(command.action === 'change_plan' || command.action === 'refund'
      ? { amountMinor: result?.amountMinor ?? command.amountMinor }
      : { amountMinor: 0 }),
  }
}

const finished = (action: CloudBillingAction): OperationResult =>
  action.providerResult?.status === 'refused'
    ? refused('provider_refused')
    : { body: doneBody(action) }

async function repeated(
  action: CloudBillingAction,
  operatorId: string,
  teamId: string,
  fingerprint: string,
) {
  if (
    action.operatorId !== operatorId ||
    action.teamId !== teamId ||
    action.fingerprint !== fingerprint
  )
    return null
  if (action.status === 'pending')
    return { status: 202 as const, body: { status: 'pending', action: action.command.action } }

  return finished(action)
}

async function subscriptionView(
  request: BillingActionRequest,
  ...rest: [SalePorts, Date, Date, number]
) {
  const loaded = await loadBillingActionContext(request, rest[1])

  return 'context' in loaded ? makeBillingActionView(request, loaded.context, ...rest) : loaded
}

function actionOperation(stage: 'preview' | 'act', deps: BillingActionDeps): Operation {
  return {
    action: stage === 'preview' ? 'billing.action-preview' : 'billing.action',
    capability: 'billing.act',
    limit: 'ticket-write',
    recordFirst: true,
    target: requestTarget,
    run: async (input) => {
      if (!enabled(deps)) return refused('not_found', 404)
      const request = parseBillingActionRequest(input.body, stage, input.now)

      if (!request) return refused('invalid_action', 400)
      const actorId = input.decision.operator.userId
      const id = billingActionDocumentId(request.purchaseId, request.attemptKey)

      if (stage === 'act') {
        const previous = await cloudBillingActions().findOne({ _id: id })

        if (previous) {
          const response = await repeated(previous, actorId, request.teamId, request.fingerprint!)

          return response ?? refused('attempt_conflict')
        }
        if (request.expiresAt! <= input.now) return refused('not_confirmed')
      }
      const expiresAt =
        stage === 'preview'
          ? new Date(input.now.getTime() + CONFIRMATION_TTL_MS)
          : request.expiresAt!
      const actionPorts = ports(deps)

      if (!(await failedRefundsKnown(request, actionPorts, input.now)))
        return refused('provider_unavailable', 503)
      const view = isResolution(request.action)
        ? await makeResolutionView(request, actionPorts, input.now, expiresAt)
        : await subscriptionView(request, actionPorts, input.now, expiresAt, keepMs(deps))

      if (!('fingerprint' in view)) return asError(view)
      if (stage === 'preview') {
        const content = billingConfirmationContent({
          teamId: request.teamId,
          purchaseId: request.purchaseId,
          intent: view.intent,
          fingerprint: view.fingerprint,
          expiresAt,
        })
        const confirmation = await (deps.ask ?? askChange)(
          askerOf(input),
          {
            action: BILLING_ACTION_TABLE[request.action].confirmation,
            targetId: targetId(request.teamId, request.purchaseId),
            content,
          },
          input.now,
        )

        if (!confirmation) return refused('passkey_required')

        return {
          body: {
            action: request.action,
            effect: view.effect,
            ...view.resolution?.details,
            effectiveAt: view.effectiveAt.toISOString(),
            amount: { minor: view.amountMinor, currency: view.currency },
            ...(view.plan ? { plan: { ...view.plan, currency: view.currency } } : {}),
            ...(view.refund ? { refund: view.refund } : {}),
            ...(view.credits ? { credits: view.credits } : {}),
            ...(view.paymentSuspended !== undefined
              ? { paymentSuspended: view.paymentSuspended }
              : {}),
            ...(view.keepUntil ? { keepUntil: view.keepUntil.toISOString() } : {}),
            fingerprint: view.fingerprint,
            expiresAt: expiresAt.toISOString(),
            confirmation,
          },
        }
      }
      if (view.fingerprint !== request.fingerprint) return refused('changed')
      const content = billingConfirmationContent({
        teamId: request.teamId,
        purchaseId: request.purchaseId,
        intent: view.intent,
        fingerprint: view.fingerprint,
        expiresAt,
      })
      const confirmed = await (deps.take ?? takeChange)(
        askerOf(input),
        { ticket: request.ticket, response: request.response, origin: input.origin },
        { actions: [BILLING_ACTION_TABLE[request.action].confirmation], content },
        input.now,
      )

      if (!confirmed || confirmed.targetId !== targetId(request.teamId, request.purchaseId))
        return refused('not_confirmed')
      if (view.resolution) {
        const resolved = await applyResolution(view.resolution.sale, {
          _id: id,
          purchaseId: request.purchaseId,
          teamId: request.teamId,
          operatorId: actorId,
          attemptKey: request.attemptKey,
          fingerprint: view.fingerprint,
          reason: request.reason,
          command: view.resolution.command,
          createdAt: input.now,
        })

        return resolved ? { body: doneBody(resolved) } : refused('changed')
      }
      const command = actionCommand(request, view)

      if (!command) return refused('offer_unavailable')
      const started = await startBillingAction({
        purchaseId: request.purchaseId,
        teamId: request.teamId,
        operatorId: actorId,
        attemptKey: request.attemptKey,
        fingerprint: view.fingerprint,
        intent: view.intent,
        expiresAt,
        command,
        now: input.now,
      })

      if (started.status === 'no_stock') return refused('no_stock')
      if (started.status === 'computers_in_use')
        return {
          status: 409,
          body: { error: { code: started.status, computers: started.computers } },
        }
      if (started.status === 'seats_in_use') return refused('seats_in_use')
      if (started.status === 'busy') return refused('busy')
      if (started.status === 'changed') return refused('changed')
      if (started.status === 'attempt_conflict') return refused('attempt_conflict')
      if (started.status === 'not_found') return refused('not_found', 404)
      if (!('action' in started)) return refused('busy')
      if (started.status === 'done') return finished(started.action)
      const result = await processBillingAction(
        started.action._id,
        actionPorts,
        input.now,
        keepMs(deps),
      )

      if (result === 'pending')
        return { status: 202, body: { status: 'pending', action: request.action } }
      const ended = await cloudBillingActions().findOne({ _id: started.action._id })

      return ended ? finished(ended) : { status: 202, body: { status: 'pending' } }
    },
  }
}

export function billingActionOperations(deps: BillingActionDeps = {}): Record<string, Operation> {
  return {
    'POST /v1/billing/preview': actionOperation('preview', deps),
    'POST /v1/billing/act': actionOperation('act', deps),
  }
}
