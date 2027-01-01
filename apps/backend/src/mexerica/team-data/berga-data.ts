import { db } from '@/lib/db'

import { BERGA_ROUTING_TEAM_DATA } from '../berga/routing-data'
import { DELEGATION_GUIDE_TEAM_DATA } from '../delegation-guide/data'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

function personal(collection: string, holds: string): TeamDataEntry {
  return {
    collection,
    holds,
    exported: false,
    why: 'Private work of the member in this team',
    eraseTeam: (teamId) =>
      db()
        .collection(collection)
        .deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => db().collection(collection).deleteMany({ userId }),
  }
}

export const BERGA_TEAM_DATA: TeamDataEntry[] = [
  personal(
    'mexerica_berga_review_modes',
    'Temporary choice to review assignments before sending, without prompts or results',
  ),
  personal('mexerica_berga_councils', 'Private choice briefs, analysis and versioned evidence'),
  personal('mexerica_berga_council_settings', 'Whether a person enables private Council requests'),
  personal('mexerica_berga_council_dismissals', 'Private choices omitted from Council invitations'),
  personal(
    'mexerica_berga_requests',
    'Delegated steps, dependencies, work reports and return address',
  ),
  personal('mexerica_berga_proposals', 'Bot and handoff proposals, answers and receipts'),
  personal(
    'mexerica_berga_specialist_receipts',
    'Choices made on private specialist suggestions, without the text',
  ),
  personal(
    'mexerica_berga_brief_preferences',
    'Sources, quiet hours, focus, digest preferences and the rules learned from answers',
  ),
  personal('mexerica_berga_brief_signals', 'Brief source references, timing and dismissals'),
  personal('mexerica_berga_autonomy', 'Private suggestions, bounded grants and approval receipts'),
  personal(
    'mexerica_alone_actions',
    'Private record of what Bots changed for the member, with the earlier value for the undo, for 30 days',
  ),
  personal('mexerica_alone_settings', 'What the member wants to be asked about first'),
  personal(
    'mexerica_berga_autopilot_proposals',
    'Private stalled-task diagnostic proposals and dismissals',
  ),
  personal(
    'mexerica_berga_autopilot_audit',
    'Private stalled-task delivery attempts, outcomes and reasons',
  ),
  personal(
    'mexerica_berga_autopilot_settings',
    'Private stalled-task scheduled check preferences and daily budgets',
  ),
  personal(
    'mexerica_berga_autopilot_rules',
    'Private stalled-task operational rules, evidence quotes and review status',
  ),
  personal(
    'mexerica_berga_director',
    'Private Director mode settings, what it last looked at, its last summary and lessons',
  ),
  personal(
    'mexerica_berga_director_log',
    'Private Director mode log of wakes, changes and reasons',
  ),
  ...BERGA_ROUTING_TEAM_DATA,
  ...DELEGATION_GUIDE_TEAM_DATA,
]
