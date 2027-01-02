import { turnRunner } from '@/lib/agent/turn-runner'
import { getTeamMembership } from '@/lib/identity'
import { heldOver } from '@/mexerica/queue-delivery/holds'

import type { ChannelTurnArgs, ChannelTurnResult } from '@/lib/agent/turn-runner'

export async function admitTeamChannelTurn(
  teamId: string,
  args: ChannelTurnArgs,
  deps = { turnRunner, getTeamMembership },
): Promise<ChannelTurnResult | { mode: 'membership_ended' }> {
  const actor = args.actorUserId ?? args.userId
  const hasMembership = async () =>
    Boolean(await deps.getTeamMembership(args.userId, teamId)) &&
    (actor === args.userId || Boolean(await deps.getTeamMembership(actor, teamId)))

  if (!(await hasMembership())) return { mode: 'membership_ended' }
  const turn = await deps.turnRunner.admitChannelTurn(args)

  if (turn.mode !== 'run') return turn
  let allowed = false

  try {
    allowed = await hasMembership()
    if (allowed) return turn

    // The channel reports the refusal. These inputs must not run on a later turn.
    heldOver(args.userId, args.sessionId, [args.message, ...turn.carried])

    return { mode: 'membership_ended' }
  } finally {
    if (!allowed) turn.release()
  }
}
