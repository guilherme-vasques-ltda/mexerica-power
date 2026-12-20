// Guard rails for automations (MEP-713).
// 1. A Bot's tools only draft: what a conversation creates is off and marked
//    `draft`; a Bot never switches an automation on, and anything a person
//    armed (legacy rows included) is read only for Bots.
// 2. Five failed runs in a row pause the automation (trigger-auto-pause.ts).
//    A run that succeeds, or the owner switching it back on, starts the count
//    over. This module stays free of database code: the access check uses it.
import { AppError } from '@/lib/errors'

/** A trigger actor as the service passes it: a user id, or a context that may name its conversation. */
type TriggerActor = string | { userId: string; sessionId?: string; agentCaller?: boolean }

export const AUTO_PAUSE_AFTER_FAILURES = 5

export type TriggerLifecycle = 'draft' | 'armed'

/** A mutation that comes from a conversation's token is a Bot's tool, not the owner in the app. */
export function isAgentCaller(actor: TriggerActor): boolean {
  if (typeof actor === 'string') return false

  return (
    actor.agentCaller === true || (typeof actor.sessionId === 'string' && actor.sessionId !== '')
  )
}

type RequestVariables = { get(key: string): unknown }

/** Whether a request comes from a Bot or a task: its conversation, agent or Bot token, or a run. */
export function agentCallerOf(c: RequestVariables): { agentCaller?: true } {
  const token = c.get('cliToken') as { kind?: string; botSessionId?: string } | undefined
  const agent =
    c.get('agentRun') === true ||
    Boolean(c.get('conversationAgent')) ||
    token?.kind === 'agent' ||
    token?.kind === 'run' ||
    Boolean(token?.botSessionId)

  return agent ? { agentCaller: true } : {}
}

/** Firing an automation, even a test fire of a draft, is the owner's order alone. */
export function assertAgentMayFire(actor: TriggerActor): void {
  if (isAgentCaller(actor))
    throw new AppError(
      403,
      'trigger_fire_needs_owner',
      'Only the owner can run this Trigger, in the app. A Bot can prepare it as a draft.',
    )
}

/** What a Bot creates is a draft that is off; a person's request is left as it is. */
export function draftForAgent<T extends { enabled?: boolean; [field: string]: unknown }>(
  input: T,
  actor: TriggerActor,
): T {
  return isAgentCaller(actor) ? { ...input, enabled: false, lifecycle: 'draft' } : input
}

export function assertAgentMayArm(
  actor: TriggerActor,
  patch: { enabled?: boolean; [field: string]: unknown },
): void {
  if (isAgentCaller(actor) && patch.enabled === true)
    throw new AppError(
      403,
      'trigger_arm_needs_owner',
      'Only the owner can switch this Trigger on, in the app. It stays a draft until then.',
    )
}

/** Only a Bot's own draft can be changed or removed by a Bot; reading stays open. */
export function assertAgentMayChange(trigger: object, actor: TriggerActor, level: string): void {
  if (
    level === 'read' ||
    !isAgentCaller(actor) ||
    (trigger as { lifecycle?: unknown }).lifecycle === 'draft'
  )
    return
  throw new AppError(
    403,
    'trigger_armed_read_only',
    'This Trigger was set up by its owner, so a Bot can read it but not change, fire or remove it.',
  )
}

/** The owner switching a Trigger on arms it and forgets the failures that paused it. */
export function humanArmUpdate(
  actor: TriggerActor,
  switchedOn: boolean,
): { $set: { lifecycle?: TriggerLifecycle }; $unset: Record<string, true> } {
  if (!switchedOn || isAgentCaller(actor)) return { $set: {}, $unset: {} }

  return {
    $set: { lifecycle: 'armed' },
    $unset: {
      consecutiveFailures: true,
      failingSince: true,
      autoPausedAt: true,
      autoPauseReason: true,
    },
  }
}
