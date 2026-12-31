// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { deleteTeamBoxes } from '@/lib/agent/devices/box-delete'
import { stopTeamTurns } from '@/lib/agent/devices/revoked-turns'
import { listTeamBoxes } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { deleteTeam } from '@/lib/identity'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export function registerTeamDisbandRoute(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  // Disband the whole team. Owner-only (enforced inside deleteTeam); the
  // ADMINISTRATOR gate just rejects non-admins early with a clean 403.
  teamScoped.delete('/', requireTeamRole('ADMINISTRATOR'), async (c) => {
    const boxes = await listTeamBoxes(c.get('teamId'))
    const result = await deleteTeam(c.get('teamId'), c.get('userId'), boxes, stopTeamTurns)

    if (result === 'deleted') {
      await deleteTeamBoxes(c.get('teamId'), boxes)

      return c.body(null, 204)
    }
    if (result === 'team_not_found') {
      throw new AppError(404, 'team_not_found', 'Team not found')
    }
    throw new AppError(403, 'forbidden', 'Only the team owner can delete the team')
  })
}
