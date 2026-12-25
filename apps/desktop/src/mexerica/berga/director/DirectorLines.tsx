import clsx from 'clsx'

import { t } from '../../../i18n'

import { verdictLabel } from './director-labels'

import type { DirectorBriefLine, DirectorVerdict } from './director-types'

const TONE: Record<DirectorVerdict, string> = {
  unblocked: 'bg-status-success/10 text-status-success',
  needs_you: 'bg-status-attention/15 text-status-warning',
  finished: 'bg-surface-sunken text-primary',
  skipped: 'bg-surface-sunken text-secondary',
}

/** The Tasks one wake looked at: a badge with what it decided, why, and a way to open each. */
export function DirectorLines({
  lines,
  onOpenSession,
}: {
  lines: DirectorBriefLine[]
  onOpenSession: (sessionId: string) => void
}) {
  return (
    <ul className="flex flex-col gap-1">
      {lines.map((line, index) => (
        <li
          key={line.sessionId || `hidden-${String(index)}`}
          className="flex items-start gap-2 text-[12px]"
        >
          <span
            className={clsx(
              'mt-px shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium',
              TONE[line.verdict],
            )}
          >
            {verdictLabel(line.verdict)}
          </span>
          <span className="min-w-0 flex-1">
            {line.sessionId ? (
              <button
                type="button"
                className="cursor-pointer font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
                onClick={() => onOpenSession(line.sessionId)}
              >
                {line.title || t('Untitled task')}
              </button>
            ) : (
              <span className="font-medium text-secondary">
                {t('A task you can no longer open')}
              </span>
            )}
            {line.reason && (
              <span className="text-secondary">
                {' '}
                ·{' '}
                {line.reason === 'sent_auto'
                  ? t('Sent automatically')
                  : line.reason === 'proposal'
                    ? t('Held for review')
                    : line.reason}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}
