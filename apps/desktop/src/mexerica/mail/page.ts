// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** The E-mail page of a team, at /teams/<team>/mail. */
export const MAIL_PAGE = 'team.mail'

let accountsAsked = false

/** The next E-mail page opened starts on its accounts instead of the mailbox. */
export const askForMailAccounts = () => {
  accountsAsked = true
}
export const mailAccountsAsked = () => accountsAsked
export const forgetMailAsk = () => {
  accountsAsked = false
}
