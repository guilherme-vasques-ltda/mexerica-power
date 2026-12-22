// What a person does with their mail accounts. Every call runs inside the plugin, so switching it off stops it.
import { consumeLocal, consumeQuota } from '@/lib/download-handoff-rate-limit'

import {
  accountView,
  getAccount,
  listAccounts,
  newAccount,
  removeAccount,
  saveAccount,
  updateAccount,
  withPassword,
} from './accounts'
import { createDraftService } from './draft-service'
import { mailErrors } from './errors'
import { createImapPool } from './imap-pool'
import { createMailbox } from './messages'
import { dialPublic } from './network'
import { runMail } from './plugin'
import { createSmtp } from './smtp'

import type { AccountRow } from './accounts'
import type {
  ActionBody,
  ConnectBody,
  MailAccount,
  MessagesQuery,
  UpdateAccountBody,
} from './contract'
import type { MailDial } from './network'
import type { MailRun, MailScope } from './plugin'

const SIGN_INS = { limit: 20, windowSeconds: 15 * 60 }

/** Each try sends a password to a server somebody typed, so tries are few. */
async function allowSignIn({ userId }: MailScope) {
  const window = { key: `mail-sign-in:${userId}`, ...SIGN_INS }
  const result = await consumeQuota(window)

  if ((result === 'unavailable' ? consumeLocal([window]) : result) !== 'allowed')
    throw mailErrors.busy()
}

export function createMailService(dial: MailDial = dialPublic) {
  const pool = createImapPool(dial)
  const smtp = createSmtp(dial)
  const mailbox = createMailbox(pool)

  /** Runs `work` on one of the person's own accounts while the plugin is on. */
  const onAccount = <T>(
    scope: MailScope,
    id: string,
    work: (row: AccountRow, run: MailRun) => Promise<T>,
  ): Promise<T> => runMail(scope, async (run) => work(await getAccount(scope, id), run))

  /** Both servers have to accept the credential before it is stored. */
  async function tryServers(row: AccountRow, { signal, guard }: MailRun) {
    try {
      await pool.use(row, signal, async () => {})
      await smtp.verify(row, signal)
    } finally {
      pool.drop(row._id)
    }
    await guard()
  }

  return {
    ...createDraftService(mailbox, smtp),

    accounts: (scope: MailScope): Promise<MailAccount[]> =>
      runMail(scope, async () => (await listAccounts(scope)).map(accountView)),

    connect: (scope: MailScope, body: ConnectBody): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        const row = await newAccount(scope, body)

        await allowSignIn(scope)
        await tryServers(row, run)

        return accountView(await saveAccount(row))
      }),

    update: (scope: MailScope, id: string, body: UpdateAccountBody): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        if (body.password) {
          const row = await getAccount(scope, id)

          await allowSignIn(scope)
          await tryServers(withPassword(scope, row, body.password), run)
        }

        return accountView(await updateAccount(scope, id, body))
      }),

    remove: (scope: MailScope, id: string): Promise<void> =>
      runMail(scope, async () => {
        await removeAccount(scope, id)
        pool.drop(id)
      }),

    folders: (scope: MailScope, id: string) => onAccount(scope, id, mailbox.folders),
    messages: (scope: MailScope, id: string, query: MessagesQuery) =>
      onAccount(scope, id, (row, run) => mailbox.page(row, run, query)),
    message: (scope: MailScope, id: string, messageId: string, images: boolean) =>
      onAccount(scope, id, (row, run) => mailbox.message(row, run, messageId, images)),
    attachment: (scope: MailScope, id: string, messageId: string, attachmentId: string) =>
      onAccount(scope, id, (row, run) => mailbox.attachment(row, run, messageId, attachmentId)),
    act: (scope: MailScope, id: string, { messageIds, action }: ActionBody) =>
      onAccount(scope, id, (row, run) => mailbox.act(row, run, messageIds, action)),
  }
}

export type MailService = ReturnType<typeof createMailService>
