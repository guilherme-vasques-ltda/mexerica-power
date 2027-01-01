// The personal Inbox, for the registry: the tokens are credentials and the marks only name items
// that stay at their source, so nothing is exported. Deleting a team or an account removes them.
import { eraseWhere } from '../personal-inbox/accounts'
import { inboxReplies } from '../personal-inbox/reply-store'
import { slackRecovery } from '../personal-inbox/slack/recovery-store'
import { unwant } from '../personal-inbox/slack/sweep-store'
import { slackThreads } from '../personal-inbox/slack/store'

import type { TeamDataEntry } from './types'

const erasers = {
  exported: false as const,
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const PERSONAL_INBOX_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_inbox_accounts',
    holds:
      "Each person's own Slack and Asana accounts in a team: the encrypted tokens and the names of the account, person and workspace",
    why: 'A connection to another service is a credential',
    ...erasers,
  },
  {
    collection: 'mexerica_inbox_pending',
    holds: 'Personal Inbox sign-ins in progress, with encrypted secrets',
    why: 'A sign-in in progress lasts minutes',
    expiresWithin: '20 minutes',
    ...erasers,
  },
  {
    collection: 'mexerica_inbox_marks',
    holds: 'What each person read, dismissed or snoozed in their Inbox: ids, versions and times',
    why: 'It depends on a connection that is not exported',
    ...erasers,
  },
  {
    collection: 'mexerica_inbox_slack_threads',
    holds:
      'The Slack threads that mention each person or that they follow: ids, times and the reason, with no message text or names',
    why: 'It depends on a connection that is not exported',
    exported: false,
    eraseTeam: async (teamId: string) => {
      await eraseWhere({ teamId })
      await slackThreads().deleteMany({ teamId })
    },
    eraseAccount: async (userId: string) => {
      await eraseWhere({ userId })
      await slackThreads().deleteMany({ userId })
    },
  },
  {
    collection: 'mexerica_inbox_slack_recovery',
    holds:
      "When each person's Slack account was last receiving, the intervals it was not, and how far reading them back got: ids and times only",
    why: 'It depends on a connection that is not exported',
    exported: false,
    eraseTeam: async (teamId: string) => {
      await eraseWhere({ teamId })
      await unwant(await slackRecovery().distinct('accountId', { teamId }))
      await slackRecovery().deleteMany({ teamId })
    },
    eraseAccount: async (userId: string) => {
      await eraseWhere({ userId })
      await unwant(await slackRecovery().distinct('accountId', { userId }))
      await slackRecovery().deleteMany({ userId })
    },
  },
  {
    collection: 'mexerica_inbox_replies',
    holds:
      'Replies sent from the personal Inbox: ids, a hash of the text and whether each arrived, never the text',
    why: 'It only stops a reply being sent twice. One not confirmed stays until the person settles it or disconnects',
    expiresWithin: '7 days once settled',
    exported: false,
    eraseTeam: async (teamId: string) => {
      await eraseWhere({ teamId })
      await inboxReplies().deleteMany({ teamId })
    },
    eraseAccount: async (userId: string) => {
      await eraseWhere({ userId })
      await inboxReplies().deleteMany({ userId })
    },
  },
  {
    collection: 'mexerica_inbox_slack_sweeps',
    holds:
      'What a Slack workspace still has to read back: channel and thread ids, times and which accounts wait for it',
    why: 'It depends on a connection that is not exported',
    exported: false,
    eraseTeam: (teamId: string) => eraseWhere({ teamId }),
    eraseAccount: (userId: string) => eraseWhere({ userId }),
  },
  {
    collection: 'mexerica_inbox_slack_pace',
    holds: 'When each Slack workspace may next be asked: workspace ids and times',
    why: 'It only keeps within the limits Slack sets',
    expiresWithin: '1 day',
    exported: false,
  },
]
