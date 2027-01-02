// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every key starts with the team and the person, so another account or team never sees this cache.
import { queryKeys } from '../../lib/query/keys'

import type { MailScope } from './client'

export const mailKeys = {
  all: ({ teamId, userId }: MailScope) => [...queryKeys.team(teamId), 'mail', userId] as const,
  state: (scope: MailScope) => [...mailKeys.all(scope), 'state'] as const,
  reminders: (scope: MailScope) => [...mailKeys.all(scope), 'reminders'] as const,
  stock: (scope: MailScope, account: string, message: string, watch: string, source: string) =>
    [...mailKeys.all(scope), 'stock', account, message, watch, source] as const,
  accounts: (scope: MailScope) => [...mailKeys.all(scope), 'accounts'] as const,
  gmail: (scope: MailScope) => [...mailKeys.all(scope), 'gmail'] as const,
  lists: (scope: MailScope) => [...mailKeys.all(scope), 'list'] as const,
  folders: (scope: MailScope, accountId: string) =>
    [...mailKeys.lists(scope), 'folders', accountId] as const,
  messages: (scope: MailScope, place: readonly string[], q: string) =>
    [...mailKeys.lists(scope), 'messages', ...place, q] as const,
  message: (scope: MailScope, accountId: string, id: string, images: boolean) =>
    [...mailKeys.all(scope), 'message', accountId, id, images] as const,
  drafts: (scope: MailScope) => [...mailKeys.all(scope), 'drafts'] as const,
  /** The accounts a request was refused for, and why. */
  refused: (scope: MailScope) => [...mailKeys.all(scope), 'refused'] as const,
}
