// Writing and sending. A message goes out once, only as the exact version the person confirmed.
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { getAccount, listAccounts } from './accounts'
import { compose, recipientsOf } from './compose'
import {
  addFile,
  claimForSending,
  contentOf,
  createDraft,
  draftView,
  dropDraft,
  dropUntouched,
  editable,
  fileBytes,
  listDrafts,
  mailDrafts,
  removeDraft,
  removeFile,
  reopenDraft,
  saveDraft,
  settle,
} from './drafts'
import { mailErrors } from './errors'
import { guardStockReply } from './stock-reply'
import { runMail } from './plugin'

import type { AccountRow } from './accounts'
import type { Mailbox } from './by-provider'
import type {
  CreatedDraft,
  Draft,
  DraftInput,
  SendBody,
  SendResult,
  UpdateDraftBody,
} from './contract'
import type { DraftContent, DraftRow, ReplySource } from './drafts'
import type { MailRun, MailScope } from './plugin'
import type { Sender } from './smtp'

/** The message is already with the server, or lost on the way: what is recorded cannot change that. */
const recorded = (step: string, work: Promise<unknown>) =>
  work.then(
    () => true,
    (error: unknown) => {
      logEvent('warn', 'mail.send.unrecorded', {
        step,
        errorName: error instanceof Error ? error.name : 'unknown',
      })

      return false
    },
  )

export function createDraftService(
  mailbox: Mailbox,
  sender: Sender<AccountRow>,
  connection?: import('./follow-up-guard').WatchContext['connection'],
) {
  const view = async (scope: MailScope, row: DraftRow): Promise<Draft> => {
    const accounts = await listAccounts(scope)

    return draftView(
      row,
      accounts.find((account) => account._id === row.accountId),
    )
  }

  const source = async (
    scope: MailScope,
    run: MailRun,
    accountId: string,
    id: string,
  ): Promise<ReplySource> => ({
    id,
    ...(await mailbox.original(await getAccount(scope, accountId), run, id)),
  })

  /** From here the draft is taken and only this call can finish it. Never throws a lost result. */
  async function deliver(
    { signal, guard }: MailRun,
    account: AccountRow,
    row: DraftRow,
    apart: { content: DraftContent; bytes: Buffer[] },
    raw: Buffer,
    beforeSend?: MailRun['guard'],
  ): Promise<SendResult> {
    try {
      await guard()
    } catch (error) {
      await recorded('release', settle(row, 'draft'))
      throw error
    }
    const { content } = apart
    const to = recipientsOf(content)
    const outcome = await sender
      .send(account, raw, to, signal, content.reply, { ...apart, guard, beforeSend })
      .catch(async (error: unknown) => {
        if (beforeSend && error instanceof AppError && error.code === 'mail_draft_changed')
          await recorded('release', settle(row, 'draft', true))
        throw error
      })

    if (outcome.state === 'refused') {
      await recorded('refused', settle(row, 'draft', Boolean(row.stockBinding)))
      throw mailErrors.refused()
    }
    if (outcome.state === 'uncertain') {
      await recorded('uncertain', settle(row, 'uncertain'))

      return { state: 'uncertain', draft: draftView({ ...row, state: 'uncertain' }, account) }
    }
    await recorded('sent', dropDraft(row, 'sending'))
    const run = { signal, guard }
    const [savedToSent] = await Promise.all([
      mailbox.keepSent(account, run, raw).catch(() => false),
      content.reply && mailbox.markAnswered(account, run, content.reply.id).catch(() => undefined),
    ])

    return { state: 'sent', rejected: outcome.rejected, savedToSent }
  }

  return {
    drafts: (scope: MailScope): Promise<Draft[]> =>
      runMail(scope, async () => {
        const [rows, accounts] = await Promise.all([listDrafts(scope), listAccounts(scope)])

        return rows.map((row) =>
          draftView(
            row,
            accounts.find((account) => account._id === row.accountId),
          ),
        )
      }),

    createDraft: (scope: MailScope, body: DraftInput): Promise<CreatedDraft> =>
      runMail(scope, async (run) => {
        const { accountId, replyTo, forward, ...content } = body
        const account = await getAccount(scope, accountId)
        const reply = replyTo ? await source(scope, run, accountId, replyTo) : undefined

        let row = await createDraft(scope, accountId, {
          ...content,
          ...(reply ? { reply } : {}),
          files: [],
        })

        if (!forward) return { draft: await view(scope, row), leftOut: [] }
        try {
          const { files, leftOut } = await mailbox.files(account, run, forward)

          for (const file of files) row = await addFile(scope, row, file)

          return { draft: await view(scope, row), leftOut }
        } catch (error) {
          // Without its files it is not the message the person asked to pass on.
          await dropUntouched(row)
          throw error
        }
      }),

    updateDraft: (scope: MailScope, id: string, body: UpdateDraftBody): Promise<Draft> =>
      runMail(scope, async (run) => {
        const { accountId, replyTo, revision, ...content } = body
        const row = await editable(scope, id, revision)
        const { files, reply: kept } = contentOf(row)

        await getAccount(scope, accountId)
        const reply =
          replyTo && replyTo !== kept?.id
            ? await source(scope, run, accountId, replyTo)
            : kept && accountId !== row.accountId
              ? { ...kept, threadId: undefined }
              : kept

        return view(
          scope,
          await saveDraft(
            scope,
            row,
            { ...content, ...(reply ? { reply } : {}), files },
            accountId,
          ),
        )
      }),

    removeDraft: (scope: MailScope, id: string): Promise<void> =>
      runMail(scope, () => removeDraft(scope, id)),

    reopenDraft: (scope: MailScope, id: string, revision: number): Promise<Draft> =>
      runMail(scope, async () => view(scope, await reopenDraft(scope, id, revision))),

    attach: (
      scope: MailScope,
      id: string,
      revision: number,
      file: { name: string; type: string; bytes: Buffer },
    ): Promise<Draft> =>
      runMail(scope, async () =>
        view(scope, await addFile(scope, await editable(scope, id, revision), file)),
      ),

    detach: (scope: MailScope, id: string, revision: number, fileId: string): Promise<Draft> =>
      runMail(scope, async () =>
        view(scope, await removeFile(scope, await editable(scope, id, revision), fileId)),
      ),

    async send(scope: MailScope, id: string, { revision, digest }: SendBody): Promise<SendResult> {
      let delivery: Promise<SendResult> | undefined

      try {
        return await runMail(scope, async (run) => {
          const row = await editable(scope, id, revision)
          const account = await getAccount(scope, row.accountId)

          if (draftView(row, account).digest !== digest) throw mailErrors.changed()
          if (row.stockBinding && (account.provider !== 'gmail' || !account.direct || !connection))
            throw mailErrors.changed()
          const content = contentOf(row)

          if (!recipientsOf(content).length)
            throw new AppError(400, 'validation_error', 'Add at least one recipient.')
          const bytes = await Promise.all(content.files.map((file) => fileBytes(scope, file)))
          const raw = await compose(account, content, bytes)

          await sender.ready(account, run, raw)
          const taken = await claimForSending(row)

          const beforeSend =
            taken.stockBinding && connection
              ? async () => {
                  try {
                    await guardStockReply(
                      { scope, run, connection, now: () => new Date() },
                      account,
                      taken,
                      content,
                      async () => {
                        if (await connection.switchedOff(scope, 'send')) throw mailErrors.changed()
                      },
                    )
                    const reserved = await mailDrafts().findOne(
                      {
                        _id: taken._id,
                        teamId: taken.teamId,
                        ownerUserId: taken.ownerUserId,
                        accountId: taken.accountId,
                        revision: taken.revision,
                        state: 'sending',
                        sendingSince: taken.sendingSince,
                      },
                      { projection: { _id: 1 } },
                    )

                    if (!reserved) throw mailErrors.changed()
                  } catch {
                    throw mailErrors.changed()
                  }
                }
              : undefined

          delivery = deliver(run, account, taken, { content, bytes }, raw, beforeSend)

          return delivery
        })
      } catch (error) {
        // The plugin was switched off, or the server lost its database, after the message was handed
        // over. The person gets what happened to the message, not that failure.
        if (!delivery) throw error

        return delivery.catch(() => {
          throw error
        })
      }
    },
  }
}
