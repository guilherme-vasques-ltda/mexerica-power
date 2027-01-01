export async function prepareTeamDeletion(
  teamId: string,
  stopTeamTurns: (teamId: string) => Promise<void>,
) {
  await stopTeamTurns(teamId)
}
