import { bridgeLinks } from './store'

/** End delivery from existing links. The conversation and its privacy markers stay in place. */
export async function revokeBlockedTeamLinks(teamIds: readonly string[]) {
  if (!teamIds.length) return

  await bridgeLinks().updateMany(
    { teamId: { $in: teamIds } },
    {
      $set: { revoked: true, grants: [], 'turns.$[queued].state': 'canceled' },
      $unset: {
        invite: '',
        bearer: '',
        bell: '',
        schedule: '',
        agent: '',
        'turns.$[queued].claimUntil': '',
      },
    },
    { arrayFilters: [{ 'queued.state': { $in: ['pending', 'claimed'] } }] },
  )
}
