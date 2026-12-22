// What a person does with their mail accounts. Every call runs inside the plugin, so switching it off stops it.
import { config } from '@/config'
import { consumeLocal, consumeQuota } from '@/lib/download-handoff-rate-limit'
import { AppError } from '@/lib/errors'

import {
  accountView,
  getAccount,
  listAccounts,
  newAccount,
  newPluginAccount,
  removeAccount,
  saveAccount,
  updateAccount,
  withPassword,
} from './accounts'
import { byProvider } from './by-provider'
import { createDraftService } from './draft-service'
import { mailErrors } from './errors'
import { createGmailConnection } from './gmail-connection'
import { createGmailMailbox } from './gmail-mailbox'
import { createImapPool } from './imap-pool'
import { createMailbox } from './messages'
import { dialPublic } from './network'
import { createOutlookConnection } from './outlook-connection'
import { createOutlookMailbox } from './outlook-mailbox'
import { createOutlookSender } from './outlook-sender'
import { runMail } from './plugin'
import { pluginAddresses } from './plugin-connection'
import { createSmtp } from './smtp'

import type { AccountRow, ImapRow, PluginRow } from './accounts'
import type {
  ActionBody,
  ConnectBody,
  ConnectGmailBody,
  GmailChoices,
  MailAccount,
  MessagesQuery,
  UpdateAccountBody,
} from './contract'
import type { MailDial } from './network'
import type { UploadPart } from './outlook-sender'
import type { MailRun, MailScope } from './plugin'
import type { PluginPost } from './plugin-connection'
import type { Sender } from './smtp'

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
  post?: PluginPost,
  upload?: UploadPart,
) {
  const pool = createImapPool(dial)
  const smtp = createSmtp(dial)
  const connection = { gmail: createGmailConnection(post), outlook: createOutlookConnection(post) }
  const gmail = createGmailMailbox(connection.gmail)
  const mailbox = byProvider(createMailbox(pool), {
    gmail: gmail.mailbox,
    outlook: createOutlookMailbox(connection.outlook),
  })
  const direct: Sender<ImapRow> = {
    ready: async () => {},
    send: (row, raw, to, signal) => smtp.send(row, raw, to, signal),
  }
  const sender = byProvider(direct, {
    gmail: gmail.sender,
    outlook: createOutlookSender(connection.outlook, upload),
  })

  /** An account of Mexerica Plugins works only while its connection does. */
  const views = async (scope: MailScope, rows: AccountRow[]): Promise<MailAccount[]> => {
    const used = new Set(rows.flatMap(({ provider }) => (provider === 'imap' ? [] : [provider])))
    const live = new Set(
      (
        await Promise.all(
          [...used].map(async (provider) =>
            (await pluginAddresses(scope, provider)).map((address) => `${provider}:${address}`),
          ),
        )
      ).flat(),
    )

    return rows.map((row) => ({
      ...accountView(row),
      ...(row.provider !== 'imap' && !live.has(`${row.provider}:${row.address}`)
        ? { status: 'reconnect' as const }
        : {}),
    }))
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
    ...createDraftService(mailbox, sender),

    accounts: (scope: MailScope): Promise<MailAccount[]> =>
      runMail(scope, async () => views(scope, await listAccounts(scope))),

    connect: (scope: MailScope, body: ConnectBody): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        const row = await newAccount(scope, body)

        await allowSignIn(scope)
        await tryServers(row, run)

        return accountView(await saveAccount(row))
      }),

    choices: (scope: MailScope, provider: PluginRow['provider']): Promise<GmailChoices> =>
      runMail(scope, async () => {
        if (provider === 'outlook' && !config.mexericaMail.outlook) throw mailErrors.outlookOff()
        const [found, rows] = await Promise.all([
          pluginAddresses(scope, provider),
          listAccounts(scope),
        ])

        return {
          addresses: found.filter((address) => rows.every((row) => row.address !== address)),
        }
      }),

    connectPlugin: (
      scope: MailScope,
      body: ConnectGmailBody,
      provider: PluginRow['provider'],
    ): Promise<MailAccount> =>
      runMail(scope, async (run) => {
        const row = await newPluginAccount(scope, body, provider)

        await connection[provider].verify(row, run)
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
