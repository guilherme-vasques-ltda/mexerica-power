import { requestUndeliveredTeamRefunds } from './refund-state'

export async function prepareTeamDeletion(
  teamId: string,
  stopTeamTurns: (teamId: string) => Promise<void>,
  now = new Date(),
) {
  await requestUndeliveredTeamRefunds(teamId, now)
  await stopTeamTurns(teamId)
}
