// What needs saying above the issues, one at a time: the most pressing first.
import { CircleAlert, CloudOff, Eye } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { PersonMark } from './marks'

import type { Issue, IssueTask, Person } from '../../../shared/mexerica/project-issues/model'
import type { ReactNode } from 'react'

function Banner({
  icon,
  asks = false,
  title,
  text,
  children,
}: {
  icon: ReactNode
  /** A question for the person, tinted like a selection. */
  asks?: boolean
  title: string
  text?: string
  children?: ReactNode
}) {
  return (
    <div
      role="status"
      className={`mx-[var(--issues-edge,0.875rem)] mb-2 flex shrink-0 items-center gap-2.5 rounded-[10px] py-2 pe-2 ps-3 text-[13px] ${asks ? 'bg-state-selected' : 'bg-surface-sunken'}`}
    >
      {icon}
      <p className="min-w-0 flex-1 text-main">
        <b className="font-semibold">{title}</b>
        {text && <span className="text-secondary"> {text}</span>}
      </p>
      {children}
    </div>
  )
}

const alert = <CircleAlert className="h-4 w-4 shrink-0 text-status-danger" aria-hidden />

export function Banners({
  offline,
  stale,
  readOnly,
  byRole = false,
  tasks,
  issues,
  ask,
  creates,
  viewer,
  saving,
  onConnect,
  onConsent,
  onRetry,
  onChoose,
}: {
  offline: boolean
  /** The last refresh failed; what is shown is from before. */
  stale: boolean
  readOnly: boolean
  /** It is their role that only reads, not the account. */
  byRole?: boolean
  tasks: IssueTask[]
  issues: Issue[]
  /** The question still open for this person, if any. */
  ask?: 'updates' | 'create'
  /** The project creates issues, so a yes covers that too. */
  creates?: boolean
  viewer: Person | null
  saving: boolean
  onConnect?: () => void
  onConsent: (allowed: boolean) => void
  onRetry: (sessionIds: string[]) => void
  onChoose: (task: IssueTask, anchor: Element) => void
}) {
  // Someone else's Task is theirs to fix; its issue already carries the mark.
  const behind = tasks.filter(
    (task) => task.own && (task.sync === 'failed' || (task.sync === 'pending' && task.errorCode)),
  )
  const choosing = tasks.find((task) => task.sync === 'choose' && task.own)

  if (offline)
    return (
      <Banner
        icon={<CloudOff className="h-4 w-4 shrink-0 text-tertiary" aria-hidden />}
        title={t('No connection.')}
        text={t('You are seeing what was already loaded.')}
      />
    )
  if (behind.length) {
    const identifier = issues.find((issue) => issue.id === behind[0]!.issueId)?.identifier

    return (
      <Banner
        icon={alert}
        title={
          behind.length > 1
            ? t('Could not update {count} issues in Linear.', { count: behind.length })
            : t('Could not update {id} in Linear.', { id: identifier ?? behind[0]!.title })
        }
        text={
          behind.every((task) => task.sync === 'pending')
            ? t('The Task goes on. It will try again on its own.')
            : t('The Task goes on.')
        }
      >
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onRetry(behind.map((task) => task.sessionId))}
        >
          {t('Try now')}
        </Button>
      </Banner>
    )
  }
  if (stale) return <Banner icon={alert} title={t('Could not refresh from Linear.')} />
  if (readOnly)
    return (
      <Banner
        icon={<Eye className="h-4 w-4 shrink-0 text-tertiary" aria-hidden />}
        title={t('Read only.')}
        text={
          byRole
            ? t('Your role in this team lets you see the issues, not change them.')
            : t('To change issues, connect your own Linear account.')
        }
      >
        {onConnect && !byRole && (
          <Button variant="secondary" size="sm" onClick={onConnect}>
            {t('Connect my account')}
          </Button>
        )}
      </Banner>
    )
  if (ask)
    return (
      <Banner
        asks
        icon={<PersonMark person={viewer} size={28} />}
        title={
          ask === 'create'
            ? t('Can your Tasks create issues in your name?')
            : t('Can your Tasks update Linear in your name?')
        }
        text={[
          ask === 'updates' &&
            t('The issue gets its status, short comments, the Task title and the PR address.'),
          creates &&
            t(
              'New Tasks without an issue will get one in Linear, in your name, with the Task title.',
            ),
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <Button size="sm" disabled={saving} onClick={() => onConsent(true)}>
          {ask === 'create' ? t('Allow') : t('Allow updates')}
        </Button>
        <Button variant="ghost" size="sm" disabled={saving} onClick={() => onConsent(false)}>
          {t('Not now')}
        </Button>
      </Banner>
    )
  if (choosing)
    return (
      <Banner
        asks
        icon={<PersonMark person={viewer} size={28} />}
        title={t('“{title}” has no issue.', { title: choosing.title })}
        text={t('Choose one so Linear follows this Task.')}
      >
        <Button
          variant="secondary"
          size="sm"
          aria-haspopup="listbox"
          onClick={(event) => onChoose(choosing, event.currentTarget)}
        >
          {t('Choose issue')}
        </Button>
      </Banner>
    )

  return null
}
