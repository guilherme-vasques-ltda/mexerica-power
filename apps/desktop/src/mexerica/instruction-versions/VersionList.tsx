import clsx from 'clsx'

import { t } from '../../i18n'
import { commentDateLabel } from '../projects-area/deliverables/labels'

import type {
  InstructionSource,
  InstructionVersion,
} from '../../../shared/mexerica/instruction-versions'

function sourceText(source: InstructionSource | undefined): string {
  switch (source) {
    case 'person':
      return t('Edited by you')
    case 'card':
      return t('Asked by the Bot, approved by you')
    case 'bot':
      return t('Written by the Bot')
    case 'import':
      return t('Imported')
    case 'restore':
      return t('Restored by you')
    case 'earlier':
      return t('From before the history')
    case undefined:
      return ''
  }
}

export function VersionList({
  rows,
  current,
  chosen,
  onPick,
}: {
  rows: InstructionVersion[]
  current: number
  chosen: number | undefined
  onPick: (revision: number) => void
}) {
  return (
    <ol
      aria-label={t('Instruction versions')}
      className="w-[220px] shrink-0 space-y-1 overflow-y-auto p-px scrollbar-thin"
    >
      {rows.map(({ revision, source, createdAt }) => (
        <li key={revision}>
          <button
            type="button"
            aria-current={revision === chosen ? 'true' : undefined}
            disabled={revision === current}
            onClick={() => onPick(revision)}
            className={clsx(
              'w-full rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus disabled:cursor-default disabled:hover:bg-transparent',
              revision === chosen && 'bg-state-selected',
            )}
          >
            <span className="block text-[12.5px] font-medium text-main">
              {revision === current
                ? t('Current version · v{n}', { n: revision })
                : `v${String(revision)}`}
            </span>
            <span className="block text-[12px] text-tertiary">
              {[sourceText(source), createdAt && commentDateLabel(createdAt)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
        </li>
      ))}
    </ol>
  )
}
