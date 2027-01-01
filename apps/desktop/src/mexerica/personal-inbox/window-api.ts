import type {
  InboxContext,
  InboxMark,
  InboxReplyOutcome,
  InboxReplyRequest,
  InboxReturn,
  InboxSignInAgain,
  InboxSource,
  PersonalInbox,
} from '../../../shared/mexerica/personal-inbox'

/** The personal Inbox calls on the window API; the sign-in itself stays in main. */
export type PersonalInboxWindowApi = {
  mexericaPersonalInboxList(teamId: string): Promise<PersonalInbox | null>
  mexericaPersonalInboxStart(
    teamId: string,
    source: InboxSource,
    again?: InboxSignInAgain,
  ): Promise<void>
  mexericaPersonalInboxReply(
    teamId: string,
    accountId: string,
    reply: InboxReplyRequest,
  ): Promise<InboxReplyOutcome>
  mexericaPersonalInboxCheckReply(teamId: string, operationId: string): Promise<InboxReplyOutcome>
  mexericaPersonalInboxResolveReply(
    teamId: string,
    operationId: string,
    sent: boolean,
  ): Promise<InboxReplyOutcome>
  mexericaPersonalInboxDisconnect(teamId: string, accountId: string): Promise<{ revoked: boolean }>
  mexericaPersonalInboxMark(teamId: string, mark: InboxMark): Promise<void>
  mexericaPersonalInboxFollow(
    teamId: string,
    accountId: string,
    key: string,
    following: boolean,
  ): Promise<void>
  mexericaPersonalInboxFollowLink(
    teamId: string,
    accountId: string,
    link: string,
  ): Promise<{ error?: string }>
  mexericaPersonalInboxAckGap(teamId: string, accountId: string, until: string): Promise<void>
  mexericaPersonalInboxContext(
    teamId: string,
    accountId: string,
    key: string,
  ): Promise<InboxContext>
  onPersonalInboxDeepLink(cb: (payload: InboxReturn) => void): () => void
}
