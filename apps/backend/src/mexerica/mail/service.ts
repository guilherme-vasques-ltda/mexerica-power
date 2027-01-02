// What a person does with their mail accounts. Every call runs inside the plugin, so switching it off stops it.
import { consumeLocal, consumeQuota } from '@/lib/download-handoff-rate-limit'
import { AppError } from '@/lib/errors'

import {
  accountView,
  getAccount,
  listAccounts,
  newAccount,
  newGmailAccount,
  removeAccount,
  saveAccount,
  updateAccount,
  withPassword,
} from './accounts'
import { byProvider } from './by-provider'
import { createDraftService } from './draft-service'
import type { FollowUpAction } from './follow-up-policy'
import { followUps } from './follow-ups'
import { mailErrors } from './errors'
import { createGmailConnection, gmailAddresses } from './gmail-connection'
import { createGmailMailbox } from './gmail-mailbox'
import { createImapPool } from './imap-pool'
import { createMailbox } from './messages'
import { dialPublic } from './network'
import { createOutlookConnection } from './outlook-direct'
import { createOutlookMailbox } from './outlook-mailbox'
import { cancelUploads } from './outlook-uploads'
import { createOutlookSender } from './outlook-sender'
import { runMail } from './plugin'
import { completeSignIn, leaveDirect, startSignIn } from './sign-in/flow'
import { giveBackFrom } from './sign-in/grants'
import { createSmtp } from './smtp'

import type { AccountRow, ImapRow } from './accounts'
import type {
  ActionBody,
  CompleteSignInBody,
  ConnectBody,
  ConnectGmailBody,
  GmailChoices,
  MailAccount,
  MessagesQuery,
  StartedSignIn,
  StartSignInBody,
  UpdateAccountBody,
} from './contract'
import type { GmailPost } from './gmail-connection'
import type { MailDial } from './network'
import type { UploadPart } from './outlook-sender'
import type { MailRun, MailScope } from './plugin'
import type { SignInDeps } from './sign-in/grants'
import type { Sender } from './smtp'
import type { GmailSuspension } from '../gmail-suspension'

const SIGN_INS = { limit: 20, windowSeconds: 15 * 60 }

/** Each try sends a password to a server somebody typed, so tries are few. */
async function allowSignIn({ userId }: MailScope) {
  const window = { key: `mail-sign-in:${userId}`, ...SIGN_INS }
  const result = await consumeQuota(window)

  if ((result === 'unavailable' ? consumeLocal([window]) : result) !== 'allowed')
    throw mailErrors.busy()
}

export function createMailService(
  dial: MailDial = dialPublic,
  post?: GmailPost,
  suspended?: GmailSuspension,
  signIn: SignInDeps = {},
  upload?: UploadPart,
) {
  const pool = createImapPool(dial)
  const smtp = createSmtp(dial)
  const connection = createGmailConnection(post, suspended, signIn)
  const gmail = createGmailMailbox(connection)
  const outlook = createOutlookConnection(signIn)
  const mailbox = byProvider(createMailbox(pool), {
    gmail: gmail.mailbox,
    outlook: createOutlookMailbox(outlook),
  })
  const direct: Sender<ImapRow> = {
    ready: async () => {},
    send: (row, raw, to, signal) => smtp.send(row, raw, to, signal),
  }
  const sender = byProvider(direct, {
    gmail: gmail.sender,
    outlook: createOutlookSender(outlook, upload),
  })

  /** A Gmail account works while its connection, or its own sign-in, does and it is not switched off. */
  const views = async (scope: MailScope, rows: AccountRow[]): Promise<MailAccount[]> => {
    const gmails = rows.filter((row) => row.provider === 'gmail')
    const [linked, directOff] = await Promise.all([
      gmails.some((row) => !row.direct) ? connection.linked(scope) : new Map<string, boolean>(),
      gmails.some((row) => row.direct) && connection.switchedOff(scope),
    ])

    return rows.map((row): MailAccount => {
      const view = accountView(row)

      if (row.provider !== 'gmail') return view
      const off = row.direct ? directOff : linked.get(row.address)

      if (off === undefined) return { ...view, status: 'reconnect' }

      return off ? { ...view, off: true } : view
    })
  }

  /** Runs `work` on one of the person's own accounts while the plugin is on. */
  const onAccount = <T>(
    scope: MailScope,
    id: string,
    work: (row: AccountRow, run: MailRun) => Promise<T>,
  ): Promise<T> => runMail(scope, async (run) => work(await getAccount(scope, id), run))

  /** Both servers have to accept the credential before it is stored. */
  async function tryServers(row: ImapRow, { signal, guard }: MailRun) {
    try {
      await pool.use(row, signal, async () => {})
      await smtp.verify(row, signal)
    } finally {
      pool.drop(row._id)
    }
    await guard()
  }

  return {
    ...createDraftService(mailbox, sender, connection),
    followUps: (scope: MailScope, action: FollowUpAction) =>
      followUps(scope, action, connection, undefined, mailbox.message),

    accounts: (scope: MailScope): Promise<MailAccount[]> =>
      runMail(scope, async () => views(scope, await listAccounts(scope))),

    connect: (scope: MailScope, body: ConnectBody): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        const row = await newAccount(scope, body)

        await allowSignIn(scope)
        await tryServers(row, run)

        return accountView(await saveAccount(row))
      }),

    gmailChoices: (scope: MailScope): Promise<GmailChoices> =>
      runMail(scope, async () => {
        const [found, rows] = await Promise.all([gmailAddresses(scope), listAccounts(scope)])

        return {
          addresses: found.filter((address) => rows.every((row) => row.address !== address)),
        }
      }),

    connectGmail: (scope: MailScope, body: ConnectGmailBody): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        const row = await newGmailAccount(scope, body)

        await connection.verify(row, run)
        await run.guard()

        return accountView(await saveAccount(row))
      }),

    update: (scope: MailScope, id: string, body: UpdateAccountBody): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        if (body.password) {
          const row = await getAccount(scope, id)

          if (row.provider !== 'imap')
            throw new AppError(400, 'validation_error', 'This account has no password here.')
          await allowSignIn(scope)
          await tryServers(withPassword(scope, row, body.password), run)
        }

        return (await views(scope, [await updateAccount(scope, id, body)]))[0]!
      }),

    remove: (scope: MailScope, id: string): Promise<void> =>
      runMail(scope, async () => {
        await cancelUploads(scope, id, outlook)
        const removed = await removeAccount(scope, id)

        pool.drop(id)
        await giveBackFrom(removed, signIn)
      }),

    startSignIn: (scope: MailScope, body: StartSignInBody): Promise<StartedSignIn> =>
      runMail(scope, () => startSignIn(scope, body, signIn)),

    completeSignIn: (scope: MailScope, body: CompleteSignInBody): Promise<MailAccount> =>
      runMail(scope, (run) => completeSignIn(scope, run, body, signIn)),

    leaveSignIn: (scope: MailScope, id: string): Promise<MailAccount> =>
      runMail(scope, async () => (await views(scope, [await leaveDirect(scope, id, signIn)]))[0]!),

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
