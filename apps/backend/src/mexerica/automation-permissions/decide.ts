// Automation permissions (MEP-1790): asked by the permission bridge, after everything that always
// asks and before the refusal of a turn nobody watches.
import { ObjectId } from 'mongodb'

import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'
import { runtimeProvider } from '@/lib/claude-code-preview/runtime-provider'
import { logError } from '@/lib/observability'
import { supportOf } from '@/mexerica/agent-capabilities'

import { standingAutomation } from './automation'
import { recordLeftOut } from './left-out'
import {
  actionTarget,
  allowsAction,
  instructionsDigest,
  nativeAction,
  savesInstructions,
} from './rule'
import { listPermissions } from './store'

import type { AutomationAction } from './rule'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'

/** The automation a turn runs, from what the server queued: one fire, by its schedule or by Run now. */
export function automationOf(messages: PendingUserMessage[]): string | undefined {
  const [fire] = messages
  const id = fire && triggerIdOf(fire)

  return messages.length === 1 &&
    fire?.source === 'agent.resource' &&
    !fire.heldMessage &&
    (fire.manualFire || fire.scheduledTriggerId === id)
    ? id
    : undefined
}

/** The instructions the fire was written from, or nothing for one queued without saying. */
export const instructionsOf = (messages: PendingUserMessage[]): string | undefined =>
  automationOf(messages) === undefined ? undefined : messages[0]?.automationInstructions

/** What a run its owner watches started from, or nothing for any other. Only the server marks it. */
export const rehearsalOf = (messages: PendingUserMessage[]): string | undefined =>
  automationOf(messages) !== undefined && messages[0]?.manualFire === true
    ? messages[0].rehearsal
    : undefined

/**
 * What a card may offer to allow for good: only in this automation, only this folder or site, and
 * only while the automation is what was rehearsed (`basis`).
 */
export type AutomationOffer = AutomationAction & { triggerId: string; basis: string }

type SkippedStep = {
  alwaysAsks: boolean
  unanswered: boolean
  /** A channel other than the one that called: Full Access lets it. */
  otherChannel?: 'post' | 'use'
  /** A command or a file of an AI that takes no permissions: Full Access lets it. */
  ownWork?: 'command' | 'file'
}

/** What the permission bridge asks of a run. */
export type RunPermissions = Pick<
  AutomationRun,
  'decide' | 'offer' | 'askOnly' | 'leftOut' | 'rehearsal'
>

/** One run of an automation. Anything else said in its turn ends what the automation may do alone. */
export class AutomationRun {
  private joined = false
  private readonly run = { id: new ObjectId(), at: new Date() }
  /** Its owner is there: what is not allowed asks them instead of being refused. */
  readonly rehearsal: boolean

  constructor(
    private readonly scope: {
      triggerId: string
      teamId: string
      userId: string
      sessionId: string
      runtimeId: string
    },
    /** The `instructionsDigest` of what this run was told to do. */
    private readonly instructions?: string,
    /** The `permissionBasis` a rehearsal started from. */
    private readonly rehearsed?: string,
    /** Its AI takes no permissions: the run only tells the owner what Full Access would let it do. */
    private readonly channelsOnly = false,
  ) {
    this.rehearsal = rehearsed !== undefined
  }

  join(): void {
    this.joined = true
  }

  /** `true` when the owner allowed this very action; otherwise what to tell the Bot. */
  async decide(toolCall: OpenAbPermissionRequest['toolCall']): Promise<true | string | undefined> {
    const action = nativeAction(toolCall)

    if (!action || this.joined || this.channelsOnly) return
    const { sessionId, runtimeId, ...scope } = this.scope

    try {
      const live = await standingAutomation(scope)

      if (
        live?.state !== 'ready' ||
        live.conversation.sessionId !== sessionId ||
        live.conversation.runtimeId !== runtimeId ||
        live.conversation.pendingUnsignedSteers?.length
      )
        return
      // A run that waited while the instructions changed takes nothing allowed to the new ones.
      const current = this.instructions === instructionsDigest(live.trigger.messageTemplate)
      const permissions = current
        ? (await listPermissions(scope)).filter(({ basis }) => basis === live.basis)
        : []

      if (permissions.some((permission) => allowsAction(permission, action)) && !this.isJoined())
        return true

      if (action.kind === 'open_site') return NOT_ALLOWED
      if (savesInstructions(action)) return INSTRUCTION_FILE
      if (!action.path) return permissions.length > 0 ? NO_REAL_PATH : NOT_ALLOWED

      return `${NOT_ALLOWED} The file is really at ${JSON.stringify(action.path)}.`
    } catch (error) {
      logError('mexerica.automation_permission.check_failed', error, {
        trigger_id: scope.triggerId,
      })
    }
  }

  /** What the owner may allow for good from this call's card, in a rehearsal nobody else spoke in. */
  offer(toolCall: OpenAbPermissionRequest['toolCall']): AutomationOffer | undefined {
    const basis = this.joined ? undefined : this.rehearsed
    const action = basis ? nativeAction(toolCall) : undefined
    const target = action && actionTarget(action)

    return basis && target ? { triggerId: this.scope.triggerId, ...target, basis } : undefined
  }

  /** For a turn that read what others wrote: a rehearsal still asks its owner, only for this once. */
  askOnly(): RunPermissions {
    return {
      rehearsal: this.rehearsal,
      decide: () => Promise.resolve(undefined),
      offer: () => undefined,
      askOnly: () => this.askOnly(),
      leftOut: (toolCall, how) => this.keepLeftOut(toolCall, how, true),
    }
  }

  /** Keeps a step that was not done, so its owner sees it and may allow it for the next runs. */
  leftOut(toolCall: OpenAbPermissionRequest['toolCall'], how: SkippedStep): Promise<void> {
    return this.keepLeftOut(toolCall, how, false)
  }

  /** Like a card, it offers no folder or site to allow for good once the turn has words of others. */
  private async keepLeftOut(
    toolCall: OpenAbPermissionRequest['toolCall'],
    { alwaysAsks, unanswered, otherChannel, ownWork }: SkippedStep,
    onlyOnce: boolean,
  ): Promise<void> {
    if (this.channelsOnly && !otherChannel && !ownWork) return
    const { sessionId: _sessionId, runtimeId: _runtimeId, ...scope } = this.scope

    try {
      const action = alwaysAsks || ownWork ? undefined : nativeAction(toolCall)

      // An automation deleted during its run keeps nothing.
      if (!(await standingAutomation(scope))) return
      const target = action && !onlyOnce && !this.joined ? actionTarget(action) : undefined

      await recordLeftOut(scope, this.run, {
        ...(action ? (target ?? { kind: action.kind }) : {}),
        ...(unanswered ? { unanswered } : {}),
        ...(otherChannel && !unanswered ? { otherChannel } : {}),
        ...(ownWork && !unanswered ? { ownWork } : {}),
      })
    } catch (error) {
      logError('mexerica.automation_left_out.failed', error, { trigger_id: scope.triggerId })
    }
  }

  private isJoined(): boolean {
    return this.joined
  }
}

/** The run a turn starts with, or none for any turn but an automation's own. */
export function automationRun(
  turn: {
    automationId?: string
    automationInstructions?: string
    rehearsal?: string
    teamId: string
    userId: string
    actorUserId?: string
    sessionId: string
    endpoint: { runtimeId?: string; provider?: string }
  },
  carried: boolean,
): AutomationRun | undefined {
  const { automationId, teamId, userId, sessionId, endpoint } = turn

  if (!automationId || carried || !endpoint.runtimeId || (turn.actorUserId ?? userId) !== userId)
    return

  // A computer's own Claude Code has no `provider` on its endpoint.
  const support = supportOf(runtimeProvider(endpoint.provider), 'automationPermissions')

  if (support === 'none') return
  // `partial`: it takes no permissions, and is refused another channel all the same.
  const takesPermissions = support === 'mexerica'

  return new AutomationRun(
    { triggerId: automationId, teamId, userId, sessionId, runtimeId: endpoint.runtimeId },
    turn.automationInstructions,
    takesPermissions ? turn.rehearsal : undefined,
    !takesPermissions,
  )
}

const NOT_ALLOWED =
  'Not run: this automation is not allowed to do this on its own, and nobody was here to approve it. ' +
  'Its owner can allow just this folder or site in the automation, under "What this automation can do alone". ' +
  'Go on with the rest and say this step was not done.'
const INSTRUCTION_FILE =
  'Not run: this file holds instructions a Bot follows, so an automation never saves it on its own, ' +
  'even in a folder its owner allowed. Go on with the rest and say this step was not done.'
const NO_REAL_PATH =
  'Not run: this computer did not say where this file really is, which an older version never does. ' +
  'Once the owner updates Mexerica on it, the folder they allowed works. Go on with the rest and say this step was not done.'
