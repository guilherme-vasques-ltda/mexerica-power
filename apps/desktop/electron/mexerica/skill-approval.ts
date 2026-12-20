import {
  parseSkillApprovalCapabilities,
  parseSkillApprovalQueue,
} from '../../shared/mexerica/skill-approval.ts'
import { call } from '../atlas/client'

import type { SkillPolicy } from '../../shared/mexerica/skill-approval.ts'

const base = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/mexerica-skill-approval`

/** The policies the server offers; an old server, or any failure, offers none. */
async function readSkillApprovalCapabilities(teamId: string): Promise<SkillPolicy[] | null> {
  try {
    return parseSkillApprovalCapabilities(await call('GET', `${base(teamId)}/capabilities`))
  } catch {
    return null
  }
}

/** New team skill approval's IPC channels, spread into main.ts's (main-channels.ts). */
export const skillApprovalChannels = {
  'mexerica:skillApprovalCapabilities': (_e: unknown, teamId: string) =>
    readSkillApprovalCapabilities(teamId),
  'mexerica:skillApprovalQueue': async (_e: unknown, teamId: string) =>
    parseSkillApprovalQueue(await call('GET', base(teamId))),
  'mexerica:skillApprovalPolicy': (_e: unknown, teamId: string, policy: SkillPolicy) =>
    call('PUT', `${base(teamId)}/policy`, { policy }, { retry: false }),
  'mexerica:skillApprovalDecide': (
    _e: unknown,
    teamId: string,
    decision: 'approve' | 'decline',
    name: string,
    revision: string,
  ) =>
    call(
      'POST',
      `${base(teamId)}/${decision === 'approve' ? 'approve' : 'decline'}`,
      { name, revision },
      { retry: false },
    ),
}
