// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The page's calls, bound to the person and team that opened it.
import type {
  ConnectBody,
  ConnectGmailBody,
  CreatedDraft,
  Draft,
  DraftInput,
  ForwardInput,
  GmailChoices,
  MailAccount,
  MailAttachment,
  MailFolder,
  MailOp,
  MailState,
  Message,
  MessageAction,
  MessagePage,
  SendResult,
  SignInInput,
  UpdateAccountBody,
} from '../../../shared/mexerica/mail-contract.ts'
import type {
  FollowUpAction,
  FollowUpCard,
  StockRecord,
} from '../../../shared/mexerica/mail-follow-ups.ts'

export type MailScope = { userId: string; teamId: string }
export type FollowUpList = { items: FollowUpCard[]; emailNotices?: boolean }

export function mailClient({ userId, teamId }: MailScope) {
  const run = <T>(op: MailOp) => window.api.mexericaMail(userId, teamId, op) as Promise<T>
  const draft = async (op: MailOp) => (await run<{ draft: Draft }>(op)).draft

  return {
    /** `null` when the server has no E-mail. */
    state: () => run<MailState | null>({ kind: 'state' }),
    activate: () => run<MailState>({ kind: 'activate' }),
    deactivate: () => run<MailState>({ kind: 'deactivate' }),
    reminders: () =>
      run<FollowUpList>({
        kind: 'followUps',
        body: { action: 'list' },
      }),
    changeReminder: (body: Exclude<FollowUpAction, { action: 'list' }>) =>
      run<
        Pick<FollowUpCard, 'linkedDecision' | 'decisionNeedsReview'> & {
          ok: true
          current?: boolean
          busy?: boolean
          reviewedCheck?: string
          source?: Message
          state?: FollowUpCard['state']
          stockRecord?: StockRecord
        }
      >({
        kind: 'followUps',
        body,
      }),
    accounts: async () => (await run<{ accounts: MailAccount[] }>({ kind: 'accounts' })).accounts,
    connect: async (body: ConnectBody) =>
      (await run<{ account: MailAccount }>({ kind: 'connect', body })).account,
    gmailChoices: async () => (await run<GmailChoices>({ kind: 'gmailChoices' })).addresses,
    connectGmail: async (body: ConnectGmailBody) =>
      (await run<{ account: MailAccount }>({ kind: 'connectGmail', body })).account,
    updateAccount: async (accountId: string, body: UpdateAccountBody) =>
      (await run<{ account: MailAccount }>({ kind: 'updateAccount', accountId, body })).account,
    removeAccount: (accountId: string) => run<void>({ kind: 'removeAccount', accountId }),
    signIn: (input: SignInInput) => window.api.mexericaMailSignIn(userId, teamId, input),
    leaveSignIn: async (accountId: string) =>
      (await run<{ account: MailAccount }>({ kind: 'leaveSignIn', accountId })).account,
    folders: async (accountId: string) =>
      (await run<{ folders: MailFolder[] }>({ kind: 'folders', accountId })).folders,
    messages: (accountId: string, folder: string, q?: string, cursor?: string) =>
      run<MessagePage>({ kind: 'messages', accountId, folder, q, cursor }),
    message: async (accountId: string, messageId: string, images?: boolean) =>
      (await run<{ message: Message }>({ kind: 'message', accountId, messageId, images })).message,
    act: (accountId: string, messageIds: string[], action: MessageAction) =>
      run<void>({ kind: 'act', accountId, messageIds, action }),
    drafts: async () => (await run<{ drafts: Draft[] }>({ kind: 'drafts' })).drafts,
    createDraft: (body: DraftInput) => draft({ kind: 'createDraft', body }),
    forward: (body: ForwardInput) => run<CreatedDraft>({ kind: 'forward', body }),
    updateDraft: (draftId: string, revision: number, body: DraftInput) =>
      draft({ kind: 'updateDraft', draftId, revision, body }),
    deleteDraft: (draftId: string) => run<void>({ kind: 'deleteDraft', draftId }),
    send: (draftId: string, revision: number, digest: string) =>
      run<SendResult>({ kind: 'send', draftId, revision, digest }),
    reopen: (draftId: string, revision: number) => draft({ kind: 'reopen', draftId, revision }),
    removeAttachment: (draftId: string, attachmentId: string, revision: number) =>
      draft({ kind: 'removeAttachment', draftId, attachmentId, revision }),
    attach: async (draftId: string, revision: number, file: File) =>
      (
        await window.api.mexericaMailAttach(userId, teamId, {
          draftId,
          revision,
          name: file.name,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })
      ).draft,
    download: (accountId: string, messageId: string, attachment: MailAttachment) =>
      window.api.mexericaMailDownload(userId, teamId, {
        accountId,
        messageId,
        attachmentId: attachment.id,
        name: attachment.name,
      }),
  }
}

export type MailClient = ReturnType<typeof mailClient>
