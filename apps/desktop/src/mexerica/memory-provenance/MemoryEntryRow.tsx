// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { StatusBadge } from '../../components/StatusBadge'
import { t } from '../../i18n'
import { openMemory } from '../memory-center/openMemory'

import type { LiveMemory, MemoryEntry } from './useLiveMemories'
import type { MemoryMatch } from '../../components/agent/panel/memoryProvenanceLabels'
import type { ReactNode } from 'react'

const matchLabel = (match: MemoryMatch) =>
  ({ text: t('same words'), meaning: t('same meaning'), both: t('words and meaning') })[match]

function rowLabel(live: LiveMemory | undefined, label: string | undefined) {
  if (typeof live === 'object')
    return (
      live.title?.trim() || live.text.split('\n')[0].trim().slice(0, 120) || t('Untitled memory')
    )

  return label ?? (live ? t('Memory unavailable') : t('Loading memory…'))
}

/** One memory the answer drew on: why it appeared and, by click, its page in Memories. */
export function MemoryEntryRow({
  entry,
  label,
  match,
  live,
  children,
}: {
  entry: MemoryEntry
  /** The one-liner saved with the conversation. */
  label?: string
  match?: MemoryMatch
  live?: LiveMemory
  children?: ReactNode
}) {
  const memory = typeof live === 'object' ? live : undefined
  const gone = live === 'gone'
  const text = rowLabel(live, label)
  const pinned = memory?.recallMode === 'profile'
  // A team memory may have been marked by someone else.
  const useful = entry.scope === 'personal' && memory?.governance?.feedback === 'useful'
  const unavailable = gone && label !== undefined
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <span
          className={clsx(
            '-my-1 min-w-0 flex-1 truncate py-1',
            gone ? 'text-tertiary' : 'text-secondary',
          )}
          title={text}
        >
          {text}
        </span>
        <span className="shrink-0 text-[11px] text-tertiary">
          {entry.scope === 'team' ? t('Team') : t('Personal')}
        </span>
        {children}
      </span>
      {(match || pinned || useful || unavailable) && (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-medium">
          {match && <StatusBadge status={matchLabel(match)} tone="neutral" />}
          {pinned && <StatusBadge status={t('pinned to your profile')} tone="neutral" />}
          {useful && <StatusBadge status={t('you marked it as useful')} tone="success" />}
          {unavailable && <span className="text-tertiary">{t('Memory unavailable')}</span>}
        </span>
      )}
    </>
  )
  const layout = '-ms-2 flex min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5'

  if (gone) return <div className={layout}>{content}</div>

  return (
    <button
      type="button"
      onClick={() => openMemory(entry)}
      className={clsx(
        layout,
        'cursor-pointer text-start outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus motion-reduce:transition-none',
      )}
    >
      {content}
    </button>
  )
}
