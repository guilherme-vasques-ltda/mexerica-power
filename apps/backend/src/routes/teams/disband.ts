// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { deleteTeamWithBoxes } from '@/lib/agent/devices/box-delete'
import { stopTeamTurns } from '@/lib/agent/devices/revoked-turns'
import { AppError } from '@/lib/errors'
import { deleteTeam } from '@/lib/identity'
import { prepareTeamDeletion } from '@/mexerica/cloud-checkout/team-deletion'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export function registerTeamDisbandRoute(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  // Disband the whole team. Owner-only (enforced inside deleteTeam); the
  // ADMINISTRATOR gate just rejects non-admins early with a clean 403.
  teamScoped.delete('/', requireTeamRole('ADMINISTRATOR'), async (c) => {
    const teamId = c.get('teamId')
    const result = await deleteTeamWithBoxes(teamId, (boxes) =>
      deleteTeam(teamId, c.get('userId'), boxes, (id) => prepareTeamDeletion(id, stopTeamTurns)),
    )

    if (result === 'deleted') return c.body(null, 204)
    if (result === 'team_not_found') {
      throw new AppError(404, 'team_not_found', 'Team not found')
    }
    throw new AppError(403, 'forbidden', 'Only the team owner can delete the team')
  })
}
