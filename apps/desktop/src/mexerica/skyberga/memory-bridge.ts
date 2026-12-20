// A Skyberga session kept in memory, for demos and tests. It follows the v2 contract closely
// enough to drive the panel: it checks the session and generation of every command, never
// resumes on its own, and never grants an action. No driver, no network.
import {
  confirmsCurrentCrop,
  DEFAULT_MODE,
  isSessionCommand,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { acceptSnapshot, canResumeSession } from './bridge.ts'

import type { DecisionConfig, SessionCommand } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { CommandError, CommandReply, SessionSnapshot, SkybergaBridge } from './bridge.ts'

export type MemoryBridge = SkybergaBridge & {
  /** Publishes a snapshot as main would, for example a fixture. Stale ones are dropped. */
  push: (snapshot: SessionSnapshot) => void
  /** The snapshot main would answer `getSnapshot` with right now. */
  current: () => SessionSnapshot | null
  /** Every valid command received, oldest first. */
  commands: readonly SessionCommand[]
}

type Scoped = Exclude<SessionCommand, { type: 'start' }>
type Of<T extends Scoped['type']> = Extract<Scoped, { type: T }>
type Outcome = { snapshot: SessionSnapshot } | { error: CommandError }
type Options = { now?: () => number; decision?: DecisionConfig }

const DEFAULT_DECISION: DecisionConfig = {
  source: 'cloud',
  consent: true,
  availability: 'available',
}

// Pauses whose cause is outside the panel: resuming is refused until main clears them.
const BLOCKED_RESUME: Partial<Record<string, CommandError>> = {
  secureInput: 'secure_input',
  tapLost: 'tap_lost',
  disconnected: 'comm_error',
}

/** The fields every state shares, one revision later, with the per-state ones cleared. */
function carry(from: SessionSnapshot) {
  return {
    sessionId: from.sessionId,
    generation: from.generation,
    revision: from.revision + 1,
    mode: from.mode,
    jevSource: from.jevSource,
    decision: from.decision,
    pauseReason: null,
    error: null,
    approval: null,
    selection: null,
    overlay: null,
  } as const
}

/** The same, under a new generation: whatever was queued or approved before no longer counts. */
function revoke(from: SessionSnapshot) {
  return { ...carry(from), generation: from.generation + 1, revision: 1 } as const
}

const to = (snapshot: SessionSnapshot): Outcome => ({ snapshot })
const refuse = (error: CommandError): Outcome => ({ error })

function resume(current: SessionSnapshot): Outcome {
  if (current.state !== 'paused_human') return refuse('invalid_command')
  if (!canResumeSession(current)) return refuse(BLOCKED_RESUME[current.pauseReason] ?? 'busy_human')

  // Resuming always looks at the screen again; an action needs a fresh approval.
  return to({ ...carry(current), state: 'observing', activity: 'resolving' })
}

/** What of the last action a mode keeps: Show me does nothing, so it carries no evidence. */
function inMode(current: SessionSnapshot, mode: Of<'setMode'>['mode']): SessionSnapshot {
  const { verified: _verified, via: _via, observedSummary: _seen, ...rest } = current

  return { ...rest, revision: current.revision + 1, mode } as SessionSnapshot
}

function setMode(current: SessionSnapshot, command: Of<'setMode'>): Outcome {
  if (current.state !== 'acting' && current.state !== 'awaiting_approval')
    return to(inMode(current, command.mode))
  // From one mode that acts to the other, what was pending stays as it was approved.
  if (command.mode !== 'show') return to(current)

  // Back to Show me is immediate and drops whatever was pending.
  return to({ ...revoke(current), mode: 'show', state: 'observing', activity: 'resolving' })
}

function respondApproval(
  current: SessionSnapshot,
  command: Of<'respondApproval'>,
  now: number,
): Outcome {
  if (current.state !== 'awaiting_approval' || current.approval.ticketId !== command.ticketId)
    return refuse('approval_invalid')
  if (now >= current.approval.expiresAt) return refuse('approval_expired')
  if (command.decision === 'deny')
    return to({
      ...revoke(current),
      state: 'paused_human',
      canResume: true,
      activity: 'none',
      pauseReason: 'approvalDeclined',
    })

  return to({
    ...carry(current),
    mode: current.mode,
    state: 'acting',
    activity: 'preparing',
    action: current.approval.action,
    overlay: current.overlay,
  })
}

function confirmCrop(
  current: SessionSnapshot,
  command: Of<'confirmPointingCrop'>,
  now: number,
): Outcome {
  if (current.state !== 'confirming_crop') return refuse('invalid_command')
  if (current.selection.selectionId !== command.selectionId) return refuse('invalid_command')
  if (command.confirmed && !confirmsCurrentCrop(current, command, now)) return refuse('cancelled')

  return to({ ...carry(current), state: 'idle', activity: 'none' })
}

function configureDecision(current: SessionSnapshot, command: Of<'configureDecision'>): Outcome {
  const decision: DecisionConfig = {
    source: command.source,
    consent: command.consent,
    availability: 'available',
  }

  return to({ ...current, revision: current.revision + 1, jevSource: command.source, decision })
}

function apply(current: SessionSnapshot, command: Scoped, now: number): Outcome {
  const paused = { state: 'paused_human', canResume: true, activity: 'none' } as const

  switch (command.type) {
    case 'stop':
      return to({
        ...revoke(current),
        state: 'stopped',
        activity: 'none',
        summary: { shown: 0, completed: 0, approved: 0, cancelled: 0, uncertain: 0 },
      })
    case 'pause':
      return to({ ...revoke(current), ...paused, pauseReason: 'manual' })
    case 'resume':
      return resume(current)
    case 'beginPointing':
      return to({ ...revoke(current), state: 'pointing', activity: 'selecting' })
    case 'endPointing':
      // Letting go never picks the work up again: the session waits for an explicit Resume.
      return current.state === 'pointing'
        ? to({ ...carry(current), ...paused, pauseReason: 'pointingEnded' })
        : refuse('invalid_command')
    case 'setMode':
      return setMode(current, command)
    case 'respondApproval':
      return respondApproval(current, command, now)
    case 'confirmPointingCrop':
      return confirmCrop(current, command, now)
    case 'configureDecision':
      return configureDecision(current, command)
  }
}

export function createMemoryBridge(
  initial: SessionSnapshot | null = null,
  options: Options = {},
): MemoryBridge {
  const now = options.now ?? Date.now
  const listeners = new Set<(snapshot: SessionSnapshot) => void>()
  const commands: SessionCommand[] = []
  let current = initial
  let sessions = 0

  function publish(next: SessionSnapshot): void {
    current = next
    for (const listener of listeners) listener(next)
  }

  function start(): CommandReply {
    // One session per Mac: a live one blocks the next, and its identity is never shared.
    if (current && current.state !== 'stopped') return { ok: false, error: 'busy_session' }
    sessions += 1
    const decision = current?.decision ?? options.decision ?? DEFAULT_DECISION

    publish({
      sessionId: `memory-session-${String(sessions)}`,
      generation: 1,
      revision: 1,
      mode: DEFAULT_MODE,
      jevSource: decision.source,
      decision,
      state: 'idle',
      activity: 'none',
      pauseReason: null,
      error: null,
      approval: null,
      selection: null,
      overlay: null,
    })

    return current ? { ok: true, snapshot: current } : { ok: false, error: 'invalid_command' }
  }

  function scoped(command: Scoped): CommandReply {
    if (current?.sessionId !== command.sessionId || current.state === 'stopped')
      return { ok: false, error: 'invalid_command' }
    if (current.generation !== command.generation) return { ok: false, error: 'stale_generation' }
    const outcome = apply(current, command, now())

    if ('snapshot' in outcome) {
      publish(outcome.snapshot)

      return { ok: true, snapshot: outcome.snapshot }
    }
    // An approval that ran out leaves the session paused; a crop that ran out is erased.
    if (outcome.error === 'approval_expired')
      publish({
        ...revoke(current),
        state: 'paused_human',
        canResume: true,
        activity: 'none',
        pauseReason: 'approvalExpired',
      })
    if (outcome.error === 'cancelled')
      publish({ ...carry(current), state: 'idle', activity: 'none' })

    return { ok: false, error: outcome.error }
  }

  return {
    commands,
    current: () => current,
    getSnapshot: () => Promise.resolve(current),
    command(command) {
      if (!isSessionCommand(command))
        return Promise.resolve({ ok: false, error: 'invalid_command' })
      commands.push(command)

      return Promise.resolve(command.type === 'start' ? start() : scoped(command))
    },
    onSnapshot(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    push(snapshot) {
      const next = acceptSnapshot(current, snapshot)

      if (next && next !== current) publish(next)
    },
  }
}
