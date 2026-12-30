// Blocking, unblocking and deleting a person's account. Asked for first, with the person's address
// typed out, then confirmed with a passkey; the rules are checked again when it is confirmed.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { users } from '@/lib/identity/shared'

import { blockAccount, unblockAccount } from '../account-block'
import { callPages } from '../pages/gateway'

import { removalEffects, removalState, removeAccount } from './account-removal'
import { askConfirmation, PERSON_ACTIONS, takeConfirmation } from './confirmations'
import { PAGES_READ } from './contract'
import { findActiveOperator } from './operators'
import { isRecordId } from './profiles'

import type { Asker, PersonAction } from './confirmations'
import type { Operation, OperationResult } from './operations'

const refused = (status: 400 | 409, code: string): OperationResult => ({
  status,
  body: { error: { code } },
})

const pageActions = {
  'suspend-pages': { source: 'pages', suspended: true },
  'restore-pages': { source: 'pages', suspended: false },
  'restore-reported-pages': { source: 'reports', suspended: false },
} as const

const pageAction = (action: PersonAction) => pageActions[action as keyof typeof pageActions]
const permitsAction = (
  action: PersonAction,
  capabilities: Parameters<Operation['run']>[0]['decision']['capabilities'],
) =>
  !pageAction(action) ||
  (capabilities.includes(PAGES_READ) &&
    (action !== 'restore-reported-pages' || capabilities.includes('moderation.decide')))

/** Whoever runs the server is never a target here, so nobody locks out themselves or the last one. */
export async function protectedFrom(operatorUserId: string, targetId: string, now: Date) {
  if (operatorUserId.toLowerCase() === targetId.toLowerCase()) return 'own_account'
  if (await findActiveOperator(targetId, now)) return 'operator_account'
  const adminTeam = config.admin.teamId

  return adminTeam && (await getTeamMembership(targetId, adminTeam)) ? 'operator_account' : null
}

async function apply(action: PersonAction, targetId: string, now: Date): Promise<OperationResult> {
  const suspension = pageAction(action)

  if (suspension) {
    if (!config.mexericaPages) return refused(409, 'pages_off')
    try {
      await callPages(config.mexericaPages, 'setSuspension', targetId, suspension)
    } catch (error) {
      if (error instanceof AppError && error.code === 'pages_not_found')
        return refused(409, 'pages_off')
      throw error
    }

    return { body: { done: action }, changed: true }
  } else if (action === 'delete') {
    const result = await removeAccount(targetId, now)

    if (result !== 'started') return refused(409, result)
  } else {
    const removal = action === 'unblock' ? await removalState(targetId) : null

    // A deletion under way keeps the account shut; one the person asked for and may still wait out does not.
    if (removal && (removal.byOperator || removal.state !== 'requested'))
      return refused(409, 'deletion_requested')
    const done = await (action === 'block' ? blockAccount : unblockAccount)(targetId, now)

    if (!done) return refused(409, 'not_found')
  }

  return { body: { done: action, removal: await removalState(targetId) }, changed: true }
}

export type PersonActionDeps = {
  ask?: typeof askConfirmation
  take?: typeof takeConfirmation
  guard?: typeof protectedFrom
  apply?: typeof apply
}

export function personActionOperations(deps: PersonActionDeps = {}): Record<string, Operation> {
  const ask = deps.ask ?? askConfirmation
  const take = deps.take ?? takeConfirmation
  const guard = deps.guard ?? protectedFrom
  const run = deps.apply ?? apply
  const askerOf = (input: Parameters<Operation['run']>[0]): Asker => ({
    userId: input.decision.operator.userId,
    sessionId: input.decision.session.id,
    clientIp: input.clientIp,
  })

  return {
    'POST /v1/people/actions/ask': {
      action: 'people.action-ask',
      capability: 'people.act',
      limit: 'search',
      run: async (input) => {
        const { body, now } = input
        const action = PERSON_ACTIONS.find((known) => known === body.action)

        if (!action || !isRecordId(body.id) || typeof body.email !== 'string')
          return refused(400, 'invalid_action')
        if (!permitsAction(action, input.decision.capabilities)) return refused(409, 'pages_off')
        const targetId = body.id.toLowerCase()
        const target = { kind: 'account' as const, id: targetId }
        const barred = await guard(input.decision.operator.userId, targetId, now)

        if (barred) return { ...refused(409, barred), target }
        const person = await users().findOne(
          { _id: new ObjectId(targetId), deletedAt: { $exists: false } },
          { projection: { email: 1 } },
        )

        if (!person) return { ...refused(409, 'not_found'), target }
        if (person.email.toLowerCase() !== body.email.trim().toLowerCase())
          return { ...refused(409, 'wrong_person'), target }
        const effects = action === 'delete' ? await removalEffects(targetId) : null

        if (effects?.ownsSharedTeam) return { ...refused(409, 'owns_shared_team'), target }
        const asked = await ask(askerOf(input), action, targetId, now)

        return asked
          ? { body: { ...asked, action, effects }, target }
          : { ...refused(409, 'passkey_required'), target }
      },
    },
    'POST /v1/people/actions/confirm': {
      action: 'people.action-confirm',
      capability: 'people.act',
      limit: 'search',
      run: async (input) => {
        const { body, now } = input
        const confirmed = await take(askerOf(input), body.ticket, body.response, input.origin, now)

        if (!confirmed) return refused(409, 'not_confirmed')
        if (!permitsAction(confirmed.action, input.decision.capabilities))
          return refused(409, 'pages_off')
        const target = { kind: 'account' as const, id: confirmed.targetId }
        const barred = await guard(input.decision.operator.userId, confirmed.targetId, now)

        if (barred) return { ...refused(409, barred), target }
        // On record before anything changes; without the record, nothing does.
        if (
          !(await input.record({
            action: `people.${confirmed.action}`,
            target,
            outcome: 'allowed',
          }))
        )
          return { status: 503, body: { error: { code: 'audit_unavailable' } }, target }
        try {
          return { ...(await run(confirmed.action, confirmed.targetId, now)), target }
        } catch (error) {
          await input.record({ action: `people.${confirmed.action}`, target, outcome: 'failed' })
          throw error
        }
      },
    },
  }
}
