// Mail accounts and drafts (MEP-1587), for the registry: each is one person's own and sealed, so none is exported.
import { ACCOUNTS } from '../mail/accounts'
import { DRAFT_FILES, DRAFTS, mailDraftFiles, mailDrafts } from '../mail/drafts'
import { eraseMailSignIns, SIGN_INS } from '../mail/sign-in/flow'
import { eraseMailConnections } from '../mail/sign-in/grants'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

const PRIVATE =
  "One person's unsent mail; the team's file never carries what is private to a person"

export const MAIL_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: ACCOUNTS,
    holds:
      "Each person's own mail accounts in a team: address, name and color shown in the app, mail servers, user name, the password sealed with the server key and whether it needs reconnecting; for Gmail and Outlook, only the address, name and color, and, when the person signed in to it from E-mail, the provider's id for the account, what they allowed and the tokens sealed with the server key",
    exported: false,
    why: 'A connection to another service is a credential; the person connects it again',
    eraseTeam: (teamId) => eraseMailConnections({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => eraseMailConnections({ ownerUserId: userId }),
  },
  {
    collection: SIGN_INS,
    holds:
      'A sign-in to a mail account that is not finished: who started it, what they asked to allow and the sealed code from the provider. Gone after ten minutes',
    exported: false,
    why: 'It only finishes one sign-in',
    eraseTeam: (teamId) => eraseMailSignIns({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => eraseMailSignIns({ ownerUserId: userId }),
  },
  {
    collection: DRAFTS,
    holds:
      "Each person's own mail drafts in a team: recipients, subject, text, the headers of the message answered and the names of the files, all sealed with the server key",
    exported: false,
    why: PRIVATE,
    eraseTeam: (teamId) => mailDrafts().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => mailDrafts().deleteMany({ ownerUserId: userId }),
  },
  {
    collection: DRAFT_FILES,
    holds: 'The files attached to those drafts, sealed with the server key',
    exported: false,
    why: PRIVATE,
    eraseTeam: (teamId) => mailDraftFiles().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => mailDraftFiles().deleteMany({ ownerUserId: userId }),
  },
]
