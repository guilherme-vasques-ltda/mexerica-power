import type { AccountRow, GmailRow, ImapRow, OutlookRow } from './accounts'
import type { createMailbox } from './messages'

/** The same operations, for the accounts of another provider. */
type For<T, Row> = {
  [K in keyof T]: T[K] extends (row: ImapRow, ...rest: infer Rest) => infer Answer
    ? (row: Row, ...rest: Rest) => Answer
    : never
}
type Methods = Record<string, (row: AccountRow, ...rest: unknown[]) => unknown>

/** What a mailbox does, whatever answers for it. */
export type MailboxOf<Row> = For<ReturnType<typeof createMailbox>, Row>
export type Mailbox = MailboxOf<AccountRow>

/** One set of operations over all: each call goes to the one that serves the account's provider. */
export const byProvider = <T extends object>(
  imap: T,
  others: { gmail: For<T, GmailRow>; outlook: For<T, OutlookRow> },
) =>
  Object.fromEntries(
    Object.keys(imap).map((name) => [
      name,
      (row: AccountRow, ...rest: unknown[]) =>
        ((row.provider === 'imap' ? imap : others[row.provider]) as unknown as Methods)[name]!(
          row,
          ...rest,
        ),
    ]),
  ) as For<T, AccountRow>
