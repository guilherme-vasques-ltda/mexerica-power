import { useTeamRole } from '../../hooks/useTeamRole'

/** The backend refuses a Viewer's writes; false until the role is known. */
export function useCanEditTeam(teamId: string | undefined): boolean {
  const role = useTeamRole(teamId)

  return role !== undefined && role !== 'VIEWER'
}
