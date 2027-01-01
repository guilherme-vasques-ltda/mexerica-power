import { INBOX_SOURCE_NAMES } from '../../../shared/mexerica/personal-inbox'
import { locale, t } from '../../i18n'

import type {
  InboxAccount,
  InboxContext,
  InboxItem,
  InboxItemReason,
  PersonalInbox,
} from '../../../shared/mexerica/personal-inbox'

export function reasonText(reason: InboxItemReason): string {
  if (reason === 'assigned') return t('Assigned to you')
  if (reason === 'comment') return t('New comment')
  if (reason === 'mention') return t('Mentioned you')

  return t('Followed conversation')
}

/** The sources this server offers, by name; the Inbox's own name before they are known. */
export function sourcesText(inbox: PersonalInbox | null | undefined): string {
  const [first, second] =
    inbox?.sources
      .filter((source) => source.available)
      .map(({ source }) => INBOX_SOURCE_NAMES[source]) ?? []

  if (second) return t('Slack and Asana')

  return first ?? t('Personal Inbox')
}

export const openInText = (source: InboxItem['source']) =>
  t('Open in {name}', { name: INBOX_SOURCE_NAMES[source] })

const momentText = (at: string) =>
  new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at))

function gapText(name: string, gap: NonNullable<InboxAccount['gap']>): string {
  const about = { name, from: momentText(gap.from), to: momentText(gap.to) }

  if (gap.recovering)
    return t(
      '{name} did not reach Mexerica between {from} and {to}. Looking for what was missed.',
      about,
    )
  const seen = t(
    '{name} did not reach Mexerica between {from} and {to}. A mention in a channel not seen before, or a reply in a thread you do not follow, may be missing.',
    about,
  )

  return gap.truncated ? `${seen} ${t('Only part of that interval could be read.')}` : seen
}

/** The one line that says what is wrong with an account. */
export function noticeText(account: InboxAccount): string {
  const name = `${INBOX_SOURCE_NAMES[account.source]} (${account.name})`

  if (account.status === 'reconnect') return t('{name} needs to be connected again.', { name })
  if (account.gap) return gapText(name, account.gap)
  if (account.reason === 'rate_limited')
    return t('{name} asked to wait, so the list may be missing items.', { name })
  if (account.coverage === 'partial')
    return t('Only part of {name} could be read, so the list may be missing items.', { name })

  return t('{name} could not be read now.', { name })
}

/** A day with no time stays that day wherever the person is. */
export function dueText(due: NonNullable<InboxItem['due']>, locale: string): string {
  const date = new Date('date' in due ? `${due.date}T00:00:00` : due.at)
  const shown = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...('at' in due && { hour: '2-digit', minute: '2-digit' }),
  }).format(date)

  return t('Due {date}', { date: shown })
}

export function linkProblem(error: string): string {
  if (error === 'personal_inbox_link_invalid') return t('That is not a link to a Slack message.')
  if (error === 'personal_inbox_link_workspace')
    return t('This link is from another workspace. Choose an account of that workspace.')
  if (error === 'personal_inbox_link_private')
    return t(
      'This account sees no public channel at that link. Private channels and direct messages cannot be followed.',
    )
  if (error === 'personal_inbox_link_missing') return t('That message was not found.')
  if (error === 'personal_inbox_rate_limited')
    return t('Slack asked to wait. Try again in a minute.')

  return t('Could not follow the thread. Try again.')
}

type Target = NonNullable<InboxContext['reply']>

/** Who a reply goes as and where, in the words of its source. */
export function replyAbout(item: InboxItem, target: Target): string {
  const account = target.as

  if (item.source === 'asana') {
    return t('Comment as {account} on {task}, {project}', {
      account,
      task: item.title,
      project: item.place,
    })
  }
  const about = { account, channel: target.place, person: target.person ?? '' }

  return target.person
    ? t('Reply as {account} in {channel}, in the thread started by {person}', about)
    : t('Reply as {account} in {channel}', about)
}

export const replySentText = (source: InboxItem['source']) =>
  source === 'asana' ? t('Comment sent') : t('Reply sent')

function commentProblem(problem: string): string {
  if (problem === 'unconfirmed')
    return t('Could not confirm that your comment arrived. Check before sending again.')
  if (problem === 'not_found') return t('Your comment was not sent. You can send it again.')
  if (problem === 'unrecorded' || problem === 'personal_inbox_reply_missing')
    return t('Mexerica has no record of this comment. Look for it before sending again.')
  if (problem === 'unreachable') return t('Could not reach the service. Nothing was sent.')
  if (problem === 'access') return t('This account can no longer comment on that task.')
  if (problem === 'rate_limited') return t('Asana asked to wait. Try again in a minute.')
  if (problem === 'changed') return t('The task or the account changed. Nothing was sent.')
  if (problem === 'personal_inbox_reply_busy')
    return t(
      'Another comment on this task is not confirmed yet. Look in Asana before trying again.',
    )

  return t('The comment was not sent. Your text is still here.')
}

export function replyProblem(source: InboxItem['source'], problem: string): string {
  if (source === 'asana') return commentProblem(problem)
  if (problem === 'unconfirmed')
    return t('Could not confirm that your reply arrived. Check before sending again.')
  if (problem === 'not_found') return t('Your reply was not sent. You can send it again.')
  if (problem === 'unrecorded' || problem === 'personal_inbox_reply_missing')
    return t('Mexerica has no record of this reply. Look for it before sending again.')
  if (problem === 'unreachable') return t('Could not reach the service. Nothing was sent.')
  if (problem === 'shared')
    return t(
      'This channel is now shared with another company. Nothing was sent. Press Send again to send it.',
    )
  if (problem === 'access') return t('This account can no longer post in that thread.')
  if (problem === 'rate_limited') return t('Slack asked to wait. Try again in a minute.')
  if (problem === 'changed') return t('The account changed while sending. Nothing was sent.')
  if (problem === 'personal_inbox_reply_busy')
    return t(
      'Another reply to this thread is not confirmed yet. Look in Slack before trying again.',
    )

  return t('The reply was not sent. Your text is still here.')
}

export function signInProblem(error: string): string {
  if (error === 'access_denied') return t('The sign-in was canceled.')
  if (error === 'personal_inbox_not_found' || error === 'personal_inbox_not_ready')
    return t('The sign-in expired. Start it again.')

  return t('The sign-in did not finish. Start it again.')
}
