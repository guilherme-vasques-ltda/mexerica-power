// What the server's own operators leave behind, for the registry: the admin access record and
// who may open the management area (MEP-557).
import { forgetGestaoTarget } from '../gestao/audit'
import { confirmations } from '../gestao/confirmations'
import { gestaoLogins } from '../gestao/login'
import { forgetOperator } from '../gestao/operators'
import { forgetAccountGestaoSessions } from '../gestao/sessions'
import { signInEvents } from '../sign-in-events/store'

import type { TeamDataEntry } from './registry'

export const ADMIN_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_sign_in_events',
    holds: 'When each account signed in and with which app; no address and no place',
    exported: false,
    why: 'Belongs to a person, not a team',
    expiresWithin: '180 days',
    eraseAccount: (userId) => signInEvents().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_admin_audit',
    holds: 'Which server admin opened which admin route, when, and its status',
    exported: false,
    why: 'Access record of the source server',
    keptBecause:
      'It is the security record of admin access; it holds only internal ids, a route and a date, and expires on its own',
    expiresWithin: '13 months',
  },
  {
    collection: 'mexerica_gestao_operators',
    holds:
      "Which accounts may open the server's management area: a role, the grant's dates and earlier grants",
    exported: false,
    why: 'Access list of the server operators, not of any team',
    eraseAccount: (userId) => forgetOperator(userId),
  },
  {
    collection: 'mexerica_gestao_audit',
    holds:
      'Each request to the management area and each change to its access list: operator, action, an internal id of what it was about, outcome and date',
    exported: false,
    why: 'Access record of the server operators',
    keptBecause:
      'It is the security record of who read or changed what; an erased account or team loses its link, and the rest expires on its own',
    expiresWithin: '13 months',
    eraseTeam: (teamId) => forgetGestaoTarget('team', teamId),
    eraseAccount: async (userId) => {
      await forgetGestaoTarget('account', userId)
      await forgetGestaoTarget('operator', userId)
    },
  },
  {
    collection: 'mexerica_gestao_sessions',
    holds: "The management area's own sign-in sessions: a hash of the token, the account and dates",
    exported: false,
    why: 'Sign-in sessions of the server operators',
    expiresWithin: '8 hours',
    eraseAccount: (userId) => forgetAccountGestaoSessions(userId),
  },
  {
    collection: 'mexerica_gestao_confirmations',
    holds:
      "Changes to an account or a support ticket waiting for the operator's passkey: hashes, internal ids and a challenge",
    exported: false,
    why: 'Confirmation in progress of a server operator',
    expiresWithin: '2 minutes',
    eraseAccount: (userId) =>
      confirmations().deleteMany({ $or: [{ operatorUserId: userId }, { targetId: userId }] }),
  },
  {
    collection: 'mexerica_gestao_logins',
    holds:
      'Sign-ins to the management area waiting for their passkey: a hash, the account and its challenge',
    exported: false,
    why: 'Sign-in in progress of a server operator',
    expiresWithin: '5 minutes',
    eraseAccount: (userId) => gestaoLogins().deleteMany({ userId }),
  },
]
