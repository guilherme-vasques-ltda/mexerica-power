import clsx from 'clsx'
import { useMemo } from 'react'

import { t } from '../../i18n'
import { useTurnChangesColorBlind } from '../turn-changes/preference'

import { readableLine } from './lineDiff'
import { compareLabel, compareTexts, countRows } from './wordDiff'

import type { Part, Row } from './wordDiff'

export type VersionText = { title: string; content: string; details?: string }

const LINE = {
  removed: { plain: 'bg-error/[0.09]', colorBlind: 'bg-diff-removed/[0.09]' },
  added: { plain: 'bg-success/[0.09]', colorBlind: 'bg-diff-added/[0.09]' },
}
const SIGN = {
  removed: { plain: 'text-error', colorBlind: 'text-diff-removed' },
  added: { plain: 'text-success', colorBlind: 'text-diff-added' },
}
const WORDS = {
  removed: { plain: 'bg-error/25', colorBlind: 'bg-diff-removed/25' },
  added: { plain: 'bg-success/25', colorBlind: 'bg-diff-added/25' },
}

type Tone = keyof (typeof LINE)['added']

function Words({ side, parts, tone }: { side: 'removed' | 'added'; parts: Part[]; tone: Tone }) {
  const Mark = side === 'removed' ? 'del' : 'ins'

  return parts.map((part, index) =>
    part.changed ? (
      <Mark
        key={index}
        className={clsx(
          'rounded-sm font-medium',
          side === 'removed' ? 'line-through' : 'underline underline-offset-2',
          WORDS[side][tone],
        )}
      >
        {part.text}
      </Mark>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  )
}

function Line({
  text,
  side,
  parts,
  tone,
  note,
}: {
  text: string
  side?: 'removed' | 'added'
  parts?: Part[]
  tone: Tone
  note?: string
}) {
  const { plain, heading } = readableLine(text)

  if (!side && !note && !plain.trim()) return <div aria-hidden className="h-2" />

  return (
    <div
      className={clsx(
        'flex gap-2 px-3 py-0.5 text-[13px] leading-6 text-main [contain-intrinsic-size:auto_28px] [content-visibility:auto]',
        side && LINE[side][tone],
        note && 'bg-surface-sunken',
        heading && 'pt-2 font-semibold',
      )}
    >
      <span
        aria-hidden
        className={clsx(
          'w-3 shrink-0 select-none text-center font-semibold',
          side ? SIGN[side][tone] : 'text-tertiary',
        )}
      >
        {side === 'added' && '+'}
        {side === 'removed' && '−'}
      </span>
      {side && (
        <span className="sr-only">{side === 'added' ? t('Added line') : t('Removed line')}</span>
      )}
      <span dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap break-words">
        {side && parts ? <Words side={side} parts={parts} tone={tone} /> : plain || '\u00a0'}
      </span>
      {note && (
        <span className="shrink-0 text-xs leading-6 font-normal text-secondary">{note}</span>
      )}
    </div>
  )
}

function RowLines({ row, tone }: { row: Row; tone: Tone }) {
  switch (row.kind) {
    case 'same':
      return <Line text={row.after} tone={tone} />
    case 'formatting':
      return <Line text={row.after} tone={tone} note={t('Only the formatting changed')} />
    case 'removed':
      return <Line text={row.before} side="removed" tone={tone} />
    case 'added':
      return <Line text={row.after} side="added" tone={tone} />
    case 'changed':
      return (
        <>
          <Line text={row.before} side="removed" parts={row.parts?.before} tone={tone} />
          <Line text={row.after} side="added" parts={row.parts?.after} tone={tone} />
        </>
      )
  }
}

/** What changed between two versions, in the reading font: removed lines in red with "−" and added
 *  in green with "+", the words that changed struck through or underlined, and a count on top.
 *  The title and the details line come in a block of their own when they changed. */
export function VersionDiff({ before, after }: { before: VersionText; after: VersionText }) {
  const tone: Tone = useTurnChangesColorBlind() ? 'colorBlind' : 'plain'
  const text = useMemo(
    () => compareTexts(before.content, after.content),
    [before.content, after.content],
  )
  const labels = [
    [`# ${before.title}`, `# ${after.title}`] as const,
    [before.details ?? '', after.details ?? ''] as const,
  ]
    .filter(([from, to]) => from !== to)
    .map(([from, to]) => compareLabel(from, to))
  const count = countRows([...labels, ...text])
  const equal = !count.changed && !count.added && !count.removed

  return (
    <>
      <p className="text-xs text-secondary">
        {equal
          ? t('The two versions are the same.')
          : t('Changed lines: {changed} · new: {added} · removed: {removed}', count)}
      </p>
      {labels.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-line-control/80 py-1">
          {labels.map((row, index) => (
            <RowLines key={index} row={row} tone={tone} />
          ))}
        </div>
      )}
      <div className="selectable overflow-hidden rounded-lg border border-line-control/80 py-1">
        {text.map((row, index) => (
          <RowLines key={index} row={row} tone={tone} />
        ))}
      </div>
    </>
  )
}
