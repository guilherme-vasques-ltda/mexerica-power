// Automation permissions (MEP-1790): asked by the permission bridge, after everything that always
// asks and before the refusal of a turn nobody watches.
import { triggerIdOf } from '@/lib/agent/trigger-missed-runs'
import { logError } from '@/lib/observability'

import { standingAutomation } from './automation'
import { allowsAction, nativeAction, savesInstructions } from './rule'
import { listPermissions } from './store'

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

/** One run of an automation. Anything else said in its turn ends what the automation may do alone. */
export class AutomationRun {
  private joined = false

  constructor(
    private readonly scope: {
      triggerId: string
      teamId: string
      userId: string
      sessionId: string
      runtimeId: string
    },
  ) {}

  join(): void {
    this.joined = true
  }

  /** `true` when the owner allowed this very action; otherwise what to tell the Bot. */
  async decide(toolCall: OpenAbPermissionRequest['toolCall']): Promise<true | string | undefined> {
    const action = nativeAction(toolCall)

    if (!action || this.joined) return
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
      const permissions = (await listPermissions(scope)).filter(({ basis }) => basis === live.basis)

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

  private isJoined(): boolean {
    return this.joined
  }
}

/** The run a turn starts with, or none for any turn but an automation's own. */
export function automationRun(
  turn: {
    automationId?: string
    teamId: string
    userId: string
    actorUserId?: string
    sessionId: string
    endpoint: { runtimeId?: string; provider?: string }
  },
  carried: boolean,
): AutomationRun | undefined {
  const { automationId, teamId, userId, sessionId, endpoint } = turn

  if (
    !automationId ||
    carried ||
    !endpoint.runtimeId ||
    endpoint.provider !== 'claude-code' ||
    (turn.actorUserId ?? userId) !== userId
  )
    return

  return new AutomationRun({
    triggerId: automationId,
    teamId,
    userId,
    sessionId,
    runtimeId: endpoint.runtimeId,
  })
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
