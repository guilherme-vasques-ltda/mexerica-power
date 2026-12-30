// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { t } from '../../i18n'

import type { GroupReplyStatus } from './status'

export function GroupReplies({
  recipients,
  mine,
}: {
  recipients: GroupReplyStatus[]
  mine: boolean
}) {
  return (
    <ul
      className={clsx(
        'mt-1 text-[11px] leading-4 text-tertiary',
        mine ? 'pe-11 text-end' : 'ps-11 text-start',
      )}
    >
      {recipients.map(({ agentId, name, responseId }) => (
        <li key={agentId} className="break-words">
          <bdi>{name}</bdi>
          {' · '}
          {responseId ? t('Replied to this message') : t('No linked reply in loaded messages')}
        </li>
      ))}
    </ul>
  )
}
