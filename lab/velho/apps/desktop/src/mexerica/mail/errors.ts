// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What each refusal of the server reads as. The server's own text is never shown.
import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

const TEXT: Record<string, () => string> = {
  mail_sign_in_failed: () =>
    t('Your email provider refused the address or the password. Use an app password.'),
  mail_unreachable: () =>
    t('We could not reach the email server. Check the server address and port.'),
  mail_host_not_allowed: () =>
    t('This server address is not allowed. Use the public server of your provider.'),
  mail_gmail_unreachable: () => t('Gmail did not answer. Try again in a moment.'),
  mail_gmail_reconnect: () =>
    t('Gmail no longer accepts this connection. Connect it again in Connectors.'),
  mail_sign_in_again: () => t('This sign-in is no longer accepted. Sign in again.'),
  mail_sign_in_expired: () => t('This sign-in expired. Start again.'),
  mail_sign_in_refused: () => t('The sign-in was not finished. Try again.'),
  mail_sign_in_access: () =>
    t('Email needs permission to read your messages. Sign in again and keep it selected.'),
  mail_sign_in_other_account: () =>
    t('You chose another account, so nothing changed. Sign in with the same address.'),
  mail_access_organize: () =>
    t('Allow changing messages for this account first, in Email accounts.'),
  mail_access_send: () => t('Allow sending for this account first, in Email accounts.'),
  access_denied: () => t('You cancelled the sign-in.'),
  mail_gmail_off: () => t('Gmail is turned off for you in this team.'),
  mail_outlook_unreachable: () => t('Outlook did not answer. Try again in a moment.'),
  mail_outlook_off: () => t('Outlook is turned off here.'),
  mail_file_elsewhere: () => t('This attachment can only be opened in Outlook.'),
  mail_account_exists: () =>
    t('This address is already connected another way. Remove that account first.'),
  mail_account_limit: () => t('You already connected the maximum number of accounts.'),
  mail_inactive: () => t('Email is turned off. Turn it on again to continue.'),
  mail_not_found: () => t('This no longer exists. Refresh the list.'),
  mail_draft_limit: () => t('You have too many drafts. Delete some and try again.'),
  mail_draft_space: () =>
    t(
      'The files in your drafts take up too much space. Delete some drafts or attachments and try again.',
    ),
  mail_move_unsupported: () =>
    t('Your email server cannot move only the selected messages, so nothing was changed.'),
  mail_search_unsupported: () =>
    t('This account cannot do this search. Use the search filters or plain words.'),
  mail_draft_changed: () => t('This draft changed. Review it before you continue.'),
  mail_send_refused: () =>
    t(
      'The email server did not accept it, so it was not sent. Check the recipients and try again.',
    ),
  mail_too_large: () => t('The message or the attachment is too large.'),
  mail_busy: () => t('Email is busy right now. Try again in a moment.'),
}

export const mailErrorCode = (error: unknown) => parseAtlasError(error).code

export const describeMailError = (code: string | undefined) =>
  TEXT[code ?? '']?.() ?? t('Something went wrong. Try again.')

export function mailError(title: string, error: unknown) {
  toast.apiError(title, error, { safeDescription: describeMailError })
}
