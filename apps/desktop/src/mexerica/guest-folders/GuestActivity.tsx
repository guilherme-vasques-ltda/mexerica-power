import { Button } from '../../components/ui/button.tsx'
import { t } from '../../i18n/index.ts'

import { preparedMessage, when } from './format.ts'

import type { GuestActivity, GuestMessage } from '../../../shared/mexerica/guest-folders.ts'

function describe({ action, guestName = '', path = '', by }: GuestActivity) {
  if (by === 'owner') {
    if (action === 'invite') return t('You invited {name}', { name: guestName })
    if (action === 'update') return t('You changed the access of {name}', { name: guestName })
    if (action === 'revoke') return t('You ended the access of {name}', { name: guestName })
    if (action === 'publish') return t('You published a version')
  }
  if (action === 'enter') return t('{name} entered', { name: guestName })
  if (action === 'list' && path === 'messages')
    return t('{name} saw the messages', { name: guestName })
  if (action === 'list') return t('{name} saw the list of files', { name: guestName })
  if (action === 'file') return t('{name} opened {file}', { name: guestName, file: path })
  if (action === 'comment') return t('{name} sent a message', { name: guestName })
  if (action === 'request') return t('{name} sent a request', { name: guestName })
  if (action === 'quota') return t('{name} reached the message limit', { name: guestName })
  if (action === 'denied') return t('{name} tried something not allowed', { name: guestName })

  return `${guestName} · ${action}`
}

export function GuestMessages({
  messages,
  onPrepare,
}: {
  messages: GuestMessage[]
  onPrepare: (text: string) => void
}) {
  if (messages.length === 0) return null

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{t('Messages from guests')}</h3>
      <ul className="flex max-h-56 flex-col gap-2 overflow-auto">
        {messages.map((message) => (
          <li key={message.id} className="rounded-lg border border-line-control p-2.5">
            <p className="text-[12px] text-tertiary">
              <bdi>{message.guestName}</bdi> · {when(message.sentAt)}
              {message.kind === 'request' && ` · ${t('Request|guest')}`}
            </p>
            <p dir="auto" className="whitespace-pre-wrap break-words">
              {message.text}
            </p>
            {message.kind === 'request' && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-1.5"
                onClick={() => onPrepare(preparedMessage(message))}
              >
                {t('Prepare message')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function GuestActivityList({ activity }: { activity: GuestActivity[] }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{t('Guest activity')}</h3>
      {activity.length === 0 ? (
        <p className="text-secondary">{t('No activity yet')}</p>
      ) : (
        <ul className="flex max-h-48 flex-col gap-1 overflow-auto text-[12px]">
          {activity.map((entry) => (
            <li key={entry.id} className="flex flex-wrap justify-between gap-x-3">
              <span className="min-w-0 break-words">
                {describe(entry)}
                {entry.count > 1 && ` (×${String(entry.count)})`}
              </span>
              <span className="text-tertiary">{when(entry.lastAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
