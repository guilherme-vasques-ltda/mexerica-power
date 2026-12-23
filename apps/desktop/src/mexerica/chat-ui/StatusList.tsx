import { sortStatusItems, STATUS_LIST_STATUSES } from '@mexerica/chat-ui'
import clsx from 'clsx'
import { CircleCheck, CircleX, Clock3 } from 'lucide-react'

import { t } from '../../i18n'

import type { StatusListBlock, StatusListStatus } from '@mexerica/chat-ui'

const STATUS = {
  failed: { icon: CircleX, color: 'text-status-danger', label: () => t('Failed|item') },
  waiting: { icon: Clock3, color: 'text-status-warning', label: () => t('Waiting|item') },
  done: { icon: CircleCheck, color: 'text-status-success', label: () => t('Done|item') },
}

/** "Failed 1 · Waiting 2 · Done 3", without the situations no item is in. */
function summary(items: StatusListBlock['props']['items']): string {
  const count = (status: StatusListStatus) => items.filter((item) => item.status === status).length

  return STATUS_LIST_STATUSES.filter((status) => count(status) > 0)
    .map((status) => `${STATUS[status].label()} ${String(count(status))}`)
    .join(' · ')
}

/** status-list@1 (MEP-1742): what is done, failed or waiting, problems first. Every field is text. */
export function StatusList({ block }: { block: StatusListBlock }) {
  const { title, items } = block.props

  return (
    <section
      aria-label={title}
      data-ui-block="status-list"
      className="my-2 rounded-xl border border-line-control bg-surface-muted p-4"
    >
      <h3 dir="auto" className="break-words text-[14px] font-medium text-main">
        {title}
      </h3>
      <p className="mt-0.5 text-[12px] tabular-nums text-tertiary">{summary(items)}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {sortStatusItems(items).map(({ label, status, detail }, i) => {
          const { icon: Icon, color, label: word } = STATUS[status]

          return (
            <li key={`${String(i)}-${label}`} className="flex items-start gap-2 text-[13px]">
              <Icon aria-hidden className={clsx('mt-0.5 size-3.5 shrink-0', color)} />
              <div dir="auto" className="min-w-0 flex-1 break-words">
                <p className="text-main">{label}</p>
                {detail && <p className="text-[12px] text-secondary">{detail}</p>}
              </div>
              <span className={clsx('shrink-0 text-[12px] font-medium', color)}>{word()}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
