import { AppError } from '@/lib/errors'

export const mailErrors = {
  signIn: () =>
    new AppError(
      422,
      'mail_sign_in_failed',
      'The mail server did not accept this address or password.',
    ),
  unreachable: () =>
    new AppError(502, 'mail_unreachable', 'The mail server did not answer. Try again in a moment.'),
  gmailUnreachable: () =>
    new AppError(502, 'mail_gmail_unreachable', 'Gmail did not answer. Try again in a moment.'),
  gmailReconnect: () =>
    new AppError(409, 'mail_gmail_reconnect', 'Connect this Gmail account again to continue.'),
  gmailOff: () => new AppError(403, 'mail_gmail_off', 'Gmail is switched off here.'),
  accessNeeded: (access: 'organize' | 'send') =>
    new AppError(
      403,
      `mail_access_${access}`,
      access === 'send'
        ? 'Allow sending for this account first.'
        : 'Allow changing messages for this account first.',
    ),
  signInAgain: () =>
    new AppError(409, 'mail_sign_in_again', 'The provider no longer accepts this sign-in.'),
  signInExpired: () =>
    new AppError(404, 'mail_sign_in_expired', 'This sign-in is no longer valid. Start again.'),
  signInRefused: () =>
    new AppError(422, 'mail_sign_in_refused', 'The provider did not finish this sign-in.'),
  readNeeded: () =>
    new AppError(422, 'mail_sign_in_access', 'E-mail needs permission to read the messages.'),
  otherAccount: () =>
    new AppError(409, 'mail_sign_in_other_account', 'This is another account. Nothing changed.'),
  outlookUnreachable: () =>
    new AppError(502, 'mail_outlook_unreachable', 'Outlook did not answer. Try again in a moment.'),
  outlookOff: () => new AppError(403, 'mail_outlook_off', 'Outlook is switched off here.'),
  exists: () =>
    new AppError(409, 'mail_account_exists', 'This address is already connected in another way.'),
  host: () => new AppError(400, 'mail_host_not_allowed', 'This mail server cannot be used.'),
  limit: () => new AppError(409, 'mail_account_limit', 'You reached the limit of mail accounts.'),
  draftLimit: () =>
    new AppError(409, 'mail_draft_limit', 'You have too many drafts. Delete some and try again.'),
  draftSpace: () =>
    new AppError(
      409,
      'mail_draft_space',
      'The files in your drafts take too much space. Delete some and try again.',
    ),
  notMade: () =>
    new AppError(502, 'mail_unreachable', 'The mail server did not make this change. Try again.'),
  moveUnsupported: () =>
    new AppError(
      409,
      'mail_move_unsupported',
      'This mail server cannot move only the selected messages. Nothing was changed.',
    ),
  searchUnsupported: () =>
    new AppError(422, 'mail_search_unsupported', 'This mail server cannot do this search.'),
  inactive: () => new AppError(409, 'mail_inactive', 'Turn on E-mail to continue.'),
  notFound: () => new AppError(404, 'mail_not_found', 'This item is no longer available.'),
  changed: () =>
    new AppError(409, 'mail_draft_changed', 'This draft changed. Review it before you continue.'),
  refused: () =>
    new AppError(
      422,
      'mail_send_refused',
      'The mail server refused this message. It was not sent.',
    ),
  fileElsewhere: () =>
    new AppError(409, 'mail_file_elsewhere', 'This attachment can only be opened in Outlook.'),
  tooLarge: () => new AppError(413, 'mail_too_large', 'This file or message is too large.'),
  busy: () =>
    new AppError(429, 'mail_busy', 'Too many attempts. Wait a few minutes and try again.'),
}
