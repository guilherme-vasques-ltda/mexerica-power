// MEP-1574: how a running chat turn meets the pause: the tool steps it feeds the guard, the
// waits on a person that hold the pause back, and the interruption that carries it out. With the
// flag off, for a turn no one watches, or for an app that did not announce the card, every part
// is a no-op and the turn only warns.
import { config } from '@/config'
import { conversationWaitsOnHuman } from '@/mexerica/mcp-extras/watchdog-registry'

import { turnPauseActive } from './active'
import { chatPostOf } from './chat'
import { createTurnPauseGuard } from './guard'
import { turnPauseWaiting } from './waiting'

import type { PausedToolUpdate } from './observer'

type RunState = {
  signal: AbortSignal
  emit: (frame: Record<string, unknown>) => void
  current: () => { streamId: string; abortController: AbortController }
}

type Args = {
  teamId: string
  userId: string
  /** Who the turn runs as, when it is not the conversation's owner. */
  actorUserId?: string
  sessionId: string
  turnKey: string
  channelIds: readonly string[]
  /** The messages that started the turn: in a chat, they name the post it answers. */
  inputs?: Parameters<typeof chatPostOf>[0]
  /** Started without anyone interactive: the scheduled and headless runs. */
  unattended: boolean
  /** The app that sent the turn announced the card with Continue, Reassign and Cancel. */
  clientCanDecide: boolean
  state: () => RunState
}

export type TurnPausing = {
  tool: (update: PausedToolUpdate) => void
  decision: (waitId: string, answered: boolean) => void
  frame: (frame: Record<string, unknown>) => void
  requests: (count: number) => void
  permission: <T extends unknown[], R>(
    handler: (...input: T) => Promise<R>,
  ) => (...input: T) => Promise<R>
  dispose: () => void
}

export function turnPausing(args: Args): TurnPausing {
  const { limits, ttlMs } = config.mexericaTurnPause

  if (!turnPauseActive() || args.unattended || !args.clientCanDecide) return noPause

  const guard = createTurnPauseGuard({
    limits,
    ttlMs,
    scope: {
      teamId: args.teamId,
      sessionId: args.sessionId,
      ownerUserId: args.userId,
      turnKey: args.turnKey,
      streamId: () => args.state().current().streamId,
      ...(args.channelIds.length === 1
        ? { channelId: args.channelIds[0], chatPostId: () => chatPostOf(args.inputs ?? []) }
        : {}),
      ...((args.actorUserId ?? args.userId) === args.userId
        ? {}
        : { askedByTeammate: true as const }),
    },
    signal: () => args.state().signal,
    emit: (frame) => {
      args.state().emit(frame)
    },
    interrupt: (reason) => {
      args.state().current().abortController.abort(reason)
    },
    waiting: () => turnPauseWaiting(args.teamId, args.userId, args.sessionId),
    waitingNow: () => conversationWaitsOnHuman(args.teamId, args.sessionId),
  })
  const waits = new Map<string, () => void>()
  const hold = (key: string) => {
    if (!waits.has(key)) waits.set(key, guard.hold())
  }
  const release = (key: string) => {
    waits.get(key)?.()
    waits.delete(key)
  }
  const holdUnless = (key: string, answered: boolean) => {
    const step = [hold, release][Number(answered)]

    step?.(key)
  }

  return {
    tool: (update: PausedToolUpdate) => {
      guard.tool(update)
    },
    /** A decision card parked the turn, or its answer came. */
    decision: (waitId: string, answered: boolean) => {
      holdUnless(`wait:${waitId}`, answered)
    },
    /** A form the Bot asked of the person opened or closed. */
    frame: (frame: Record<string, unknown>) => {
      if (frame.type !== 'mcp-elicitation-state' || typeof frame.elicitationId !== 'string') return
      if (frame.state === 'pending' || frame.state === 'resolved')
        holdUnless(`form:${frame.elicitationId}`, frame.state === 'resolved')
    },
    /** The runtime lists requests it is waiting for a person to answer. */
    requests: (count: number) => {
      holdUnless('requests', count === 0)
    },
    /** Wraps the permission handler so a pending permission holds the pause back. */
    permission:
      <T extends unknown[], R>(handler: (...input: T) => Promise<R>) =>
      async (...input: T): Promise<R> => {
        const releaseHold = guard.hold()

        try {
          return await handler(...input)
        } finally {
          releaseHold()
        }
      },
    dispose: () => {
      guard.dispose()
      for (const drop of waits.values()) drop()
      waits.clear()
    },
  }
}

const noPause: TurnPausing = {
  tool: () => {},
  decision: () => {},
  frame: () => {},
  requests: () => {},
  permission: (handler) => handler,
  dispose: () => {},
}
